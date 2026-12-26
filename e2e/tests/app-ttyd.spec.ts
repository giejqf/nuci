// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-ttyd/src/api';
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

test('ttyd: stage port 7682 on loopback, start ttyd, verify live HTTP terminal page and embedded iframe', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/ttyd');
	try {
		await ssh('/etc/init.d/ttyd stop >/dev/null 2>&1 || true');

		await login(page, 'services/ttyd');
		await page
			.getByTestId('ttyd-instances')
			.getByRole('button', { name: /^Edit / })
			.click();

		// Stage port 7682 and bind lo so loopback HTTP probe succeeds.
		await page.getByTestId('ttyd-port').fill('7682');
		await page.getByTestId('ttyd-interface').fill('lo');
		// Keeps what is typed, also the space before an argument.
		await page.getByTestId('ttyd-command').fill('');
		await page.getByTestId('ttyd-command').pressSequentially('/bin/login -p');
		await expect(page.getByTestId('ttyd-command')).toHaveValue('/bin/login -p');
		// ttyd would take this "-p" for its own port option and exit.
		await page.getByTestId('ttyd-instances-done').click();
		await expect(page.getByText('Put -- before the program')).toBeVisible();
		await page.getByTestId('ttyd-command').fill('-- /bin/login -p');
		await page.getByTestId('ttyd-instances-done').click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });
		expect(await ssh('uci get ttyd.@ttyd[0].command')).toBe('-- /bin/login -p\n');

		// Start ttyd via UI and verify live HTTP response on 127.0.0.1:7682.
		await page.getByTestId('ttyd-start').click();
		await expect(page.getByTestId('ttyd-running')).toHaveText('Running', { timeout: 15000 });

		const st = await rpc.client.call<Status>('nuci.ttyd', 'status');
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.running)).toBe(true);

		const probe = await ssh(`
			for _ in 1 2 3 4 5 6 7 8 9 10; do
				printf 'GET / HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n' |
					nc 127.0.0.1 7682 > /tmp/nuci-ttyd-probe 2>/dev/null
				grep -q '^HTTP/1.[01] 200' /tmp/nuci-ttyd-probe &&
					grep -qi '<html' /tmp/nuci-ttyd-probe && echo TTYD_HTTP_OK && break
				sleep 1
			done
			rm -f /tmp/nuci-ttyd-probe
		`);
		expect(probe).toContain('TTYD_HTTP_OK');

		// Switch to Terminal tab and check embedded iframe src uses port 7682.
		await page.getByRole('tab', { name: 'Terminal' }).click();
		await expect(page.getByTestId('ttyd-iframe')).toHaveAttribute('src', /:7682$/);

		// Stop ttyd via UI.
		await page.getByTestId('ttyd-stop').click();
		await expect(page.getByTestId('ttyd-running')).toHaveText('Stopped', { timeout: 15000 });
		await expect(page.getByTestId('ttyd-iframe')).toHaveCount(0);
	} finally {
		await ssh(`
			/etc/init.d/ttyd stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/ttyd
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'ttyd',
	route: 'services/ttyd',
	username: 'nucittydview',
	ready: 'ttyd-instances',
	control: {
		object: 'nuci.ttyd',
		method: 'service',
		args: { action: 'start' },
	},
});
