// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { UstreamerStatus } from '../../apps/nuci-app-ustreamer/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
const execFileAsync = promisify(execFile);

async function ssh(script: string): Promise<string> {
	const child = execFileAsync(
		'bash',
		[
			'-c',
			`. tools/qemu/common.sh\nNUCI_SSH_PORT=${Number(process.env.NUCI_SSH_PORT ?? 2222)}\nlab_ssh 'sh -s'`,
		],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			encoding: 'utf8',
			timeout: 45000,
		},
	);
	child.child.stdin?.end(script);
	const { stdout } = await child;
	return stdout;
}

/** Fetches a camera's state on the router, waiting for it to listen. */
const probe = (port: number) => `
	for i in $(seq 1 20); do
		wget -qO- http://127.0.0.1:${port}/state 2>/dev/null && exit 0
		sleep 1
	done
	exit 1
`;

test('ustreamer: two cameras run with the applied settings and stop', async ({ page }) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/ustreamer');
	const status = () => rpc.client.call<UstreamerStatus>('nuci.ustreamer', 'status');
	const apply = async () => {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 30000 });
	};
	try {
		await ssh(`
			/etc/init.d/ustreamer stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/ustreamer
config ustreamer 'video0'
	option enabled '0'
	option device '/dev/video0'
	option nuci_unknown 'kept'
EOF_UCI
		`);

		await login(page, 'services/ustreamer');
		await expect(page.getByTestId('ustreamer-version')).toContainText('6.');
		// The init script starts nothing while no camera is switched on.
		await expect(page.getByTestId('ustreamer-off')).toBeVisible();
		await expect(page.getByTestId('ustreamer-start')).toBeDisabled();
		await expect(page.getByTestId('ustreamer-state-video0')).toHaveText('Off');

		// A new camera stages nothing before Done, and Done refuses a wrong port.
		await page.getByTestId('ustreamer-cameras-add').click();
		const editor = page.getByTestId('ustreamer-cameras-editor');
		await editor.getByTestId('ustreamer-cameras-name').fill('nuci_test');
		await editor.getByTestId('ustreamer-device').fill('/dev/null');
		await editor.getByRole('tab', { name: 'Web server', exact: true }).click();
		await editor.getByTestId('ustreamer-host').fill('127.0.0.1');
		// video0 has the default port 8080, although it does not say so.
		await expect(editor.getByTestId('ustreamer-port')).toHaveValue('8081');
		await editor.getByTestId('ustreamer-port').fill('8080');
		await page.getByTestId('ustreamer-cameras-done').click();
		await expect(editor.getByText('Another camera already uses this port.')).toBeVisible();
		await editor.getByTestId('ustreamer-port').fill('8089');
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('ustreamer-cameras-done').click();

		await page.locator('[data-section=video0]').getByRole('button', { name: /^Edit/ }).click();
		await editor.getByTestId('ustreamer-enabled').check();
		await editor.getByTestId('ustreamer-device').fill('/dev/zero');
		await editor.getByTestId('ustreamer-resolution').fill('800x600');
		await editor.getByRole('tab', { name: 'Shared memory', exact: true }).click();
		await editor.getByTestId('ustreamer-h264-sink').fill('nuci-test.h264');
		await editor.getByLabel('H.264 reader timeout (seconds)').fill('12');
		await page.getByTestId('ustreamer-cameras-done').click();
		await apply();
		expect(await ssh('uci show ustreamer')).toContain("ustreamer.video0.nuci_unknown='kept'");

		await page.getByTestId('ustreamer-start').click();
		await expect(page.getByTestId('ustreamer-stop')).toBeEnabled({ timeout: 15000 });
		for (const camera of ['video0', 'nuci_test'])
			await expect(page.getByTestId(`ustreamer-state-${camera}`)).toHaveText('Running', {
				timeout: 15000,
			});

		const st = await status();
		expect(st.version).toMatch(/^6\./);
		expect(st.instances.map((i) => [i.device, i.port, i.running])).toEqual([
			['/dev/zero', '8080', true],
			['/dev/null', '8089', true],
		]);
		const first = JSON.parse(await ssh(probe(8080)));
		expect(first.ok).toBe(true);
		expect(first.result.source.resolution).toEqual({ width: 800, height: 600 });
		expect(first.result.sinks).toHaveProperty('h264');
		expect(JSON.parse(await ssh(probe(8089))).ok).toBe(true);
		expect(await ssh("tr '\\0' ' ' < /proc/$(pgrep -f -- '--port 8080')/cmdline")).toContain(
			'--h264-sink-client-ttl 12',
		);

		// Only the camera the browser can reach has a link to its stream.
		await expect(page.getByTestId('ustreamer-stream-video0')).toHaveAttribute(
			'href',
			/:8080\/$/,
		);
		await expect(page.getByTestId('ustreamer-stream-nuci_test')).toHaveCount(0);

		// Applying a change restarts the running cameras.
		await page
			.locator('[data-section=nuci_test]')
			.getByRole('button', { name: /^Delete/ })
			.click();
		await apply();
		await expect.poll(async () => (await status()).instances.length).toBe(1);

		await page.getByTestId('ustreamer-stop').click();
		await expect(page.getByTestId('ustreamer-start')).toBeEnabled({ timeout: 15000 });
		await expect(page.getByTestId('ustreamer-state-video0')).toHaveText('Stopped');
	} finally {
		await ssh(`
			/etc/init.d/ustreamer stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/ustreamer
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'ustreamer',
	route: 'services/ustreamer',
	username: 'nuciustreamerview',
	ready: 'ustreamer-running',
	readonlyControls: ['ustreamer-start', 'ustreamer-cameras-add'],
	control: {
		object: 'nuci.ustreamer',
		method: 'service',
		args: { action: 'start' },
	},
	config: { name: 'ustreamer', section: 'video0', option: 'port', value: '8088' },
});
