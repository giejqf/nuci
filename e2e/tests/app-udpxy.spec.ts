// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { UdpxyStatus } from '../../apps/nuci-app-udpxy/src/api';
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

test('udpxy: add a relay in the dialog, start it and read its status page', async ({ page }) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/udpxy');
	try {
		await ssh(`
			/etc/init.d/udpxy stop >/dev/null 2>&1 || true
			printf "config udpxy\\n\\toption disabled '1'\\n\\toption port '4022'\\n" >/etc/config/udpxy
		`);

		await login(page, 'services/udpxy');
		await page.getByTestId('udpxy-instances-add').click();
		const editor = page.getByTestId('udpxy-instances-editor');

		// Values udpxy refuses keep the dialog open and are not staged.
		await editor.getByTestId('udpxy-port').fill('70000');
		await editor.getByTestId('udpxy-bind').fill('::1');
		await editor.getByTestId('udpxy-buffer-size').fill('2048');
		await page.getByTestId('udpxy-instances-done').click();
		await expect(editor.getByRole('alert')).toHaveCount(3);
		await expect(editor).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);

		await editor.getByTestId('udpxy-port').fill('4023');
		await editor.getByTestId('udpxy-bind').fill('127.0.0.1');
		await editor.getByTestId('udpxy-buffer-size').fill('32Kb');
		await editor.getByTestId('udpxy-max-clients').fill('7');
		await page.getByTestId('udpxy-instances-done').click();
		await expect(editor).toBeHidden();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('udpxy-start').click();
		await expect(page.getByTestId('udpxy-running')).toHaveText('Running', { timeout: 15000 });

		const st = await rpc.client.call<UdpxyStatus>('nuci.udpxy', 'status');
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.running)).toBe(true);

		// The running relay has the values from the dialog and answers HTTP itself.
		const cmdline = await ssh(`tr '\\0' ' ' </proc/$(pidof udpxy | cut -d' ' -f1)/cmdline`);
		expect(cmdline).toContain('-a 127.0.0.1 -p 4023 -c 7 -B 32Kb');
		await expect
			.poll(() => ssh('uclient-fetch -q -T 3 -O - http://127.0.0.1:4023/status || true'), {
				timeout: 20000,
			})
			.toContain('udpxy status');

		// A change to the applied settings restarts the relay.
		await page.getByRole('button', { name: 'Edit 4023' }).click();
		await editor.getByTestId('udpxy-port').fill('4024');
		await page.getByTestId('udpxy-instances-done').click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });
		await expect
			.poll(() => ssh('uclient-fetch -q -T 3 -O - http://127.0.0.1:4024/status || true'), {
				timeout: 20000,
			})
			.toContain('udpxy status');

		await page.getByTestId('udpxy-stop').click();
		await expect(page.getByTestId('udpxy-running')).toHaveText('Stopped', { timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/udpxy stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/udpxy
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'udpxy',
	route: 'services/udpxy',
	username: 'nuciudpxyview',
	ready: 'udpxy-running',
	control: {
		object: 'nuci.udpxy',
		method: 'service',
		args: { action: 'start' },
	},
});
