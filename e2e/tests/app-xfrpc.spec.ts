// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { XfrpcStatus } from '../../apps/nuci-app-xfrpc/src/api';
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

test('xfrpc: stage loopback server & secret token, start xfrpc, verify running PID and redacted generated INI', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/xfrpc');
	try {
		await ssh('/etc/init.d/xfrpc stop >/dev/null 2>&1 || true');

		await login(page, 'services/xfrpc');
		await expect(page.getByTestId('xfrpc-server-addr')).toBeVisible();

		await page.getByTestId('xfrpc-enabled').check();
		await page.getByTestId('xfrpc-server-addr').fill('127.0.0.1');
		await page.getByTestId('xfrpc-server-port').fill('7009');
		await page.getByTestId('xfrpc-token').fill('nuci-top-secret-token');

		// A proxy: nothing is staged while a value is wrong (the daemon exits on "25").
		await page.getByTestId('xfrpc-proxies-add').click();
		const done = page.getByTestId('xfrpc-proxies-done');
		await page.getByTestId('xfrpc-proxies-name').fill('nuci-e2e');
		await page.getByTestId('xfrpc-proxies-local-port').fill('80');
		await page.getByTestId('xfrpc-proxies-remote-port').fill('6099');
		await page.getByTestId('xfrpc-proxies-start-time').fill('25');
		await done.click();
		const editor = page.getByTestId('xfrpc-proxies-editor');
		await expect(editor.getByText('Enter an hour from 0 to 23.')).toBeVisible();
		await expect(
			editor.getByText('Use up to 48 letters, digits and underscores.'),
		).toBeVisible();
		await page.getByTestId('xfrpc-proxies-start-time').fill('');
		await page.getByTestId('xfrpc-proxies-name').fill('nuci_e2e');
		await done.click();
		await expect(page.getByTestId('xfrpc-proxies')).toContainText('nuci_e2e');
		await expect(page.getByTestId('xfrpc-proxies')).toContainText('127.0.0.1:80');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('xfrpc-start').click();
		await expect(page.getByTestId('xfrpc-stop')).toBeEnabled({ timeout: 15000 });

		const st = await rpc.client.call<XfrpcStatus>('nuci.xfrpc', 'status');
		expect(st.running).toBe(true);
		expect(st.generated_ini).toContain('server_addr = 127.0.0.1');
		expect(st.generated_ini).toContain('server_port = 7009');
		expect(st.generated_ini).toContain('[nuci_e2e]');
		expect(st.generated_ini).toContain('remote_port = 6099');
		expect(st.generated_ini).toContain('token = [redacted]');
		expect(st.generated_ini).not.toContain('nuci-top-secret-token');

		await page.getByRole('tab', { name: 'Generated configuration' }).click();
		await expect(page.getByTestId('xfrpc-generated-ini')).toContainText(
			'server_addr = 127.0.0.1',
		);

		await page.getByTestId('xfrpc-stop').click();
		await expect(page.getByTestId('xfrpc-start')).toBeEnabled({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/xfrpc stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/xfrpc
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'xfrpc',
	route: 'services/xfrpc',
	username: 'nucixfrpcview',
	ready: 'xfrpc-running',
	control: {
		object: 'nuci.xfrpc',
		method: 'service',
		args: { action: 'start' },
	},
});
