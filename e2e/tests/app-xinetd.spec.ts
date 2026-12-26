// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { XinetdStatus } from '../../apps/nuci-app-xinetd/src/api';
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

test('xinetd: add loopback UNLISTED TCP service on port 19876, start xinetd, verify live socket-activated /bin/echo response', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/xinetd');
	try {
		await ssh('/etc/init.d/xinetd stop >/dev/null 2>&1 || true');

		await login(page, 'services/xinetd');
		await page.getByTestId('xinetd-services-add').click();
		const done = page.getByTestId('xinetd-services-done');
		await page.getByTestId('xinetd-name').fill('bad name!');
		await done.click();
		await expect(page.getByTestId('xinetd-services-editor').getByRole('alert')).toContainText([
			'Use up to 48 letters',
			'required',
			'required',
		]);
		await page.getByTestId('xinetd-name').fill('nuci_echo');
		await page.getByTestId('xinetd-bind').fill('127.0.0.1');
		await page.getByTestId('xinetd-port').fill('19876');
		await page.getByTestId('xinetd-server').fill('/bin/echo');
		// The init script would turn this into a second service.
		await page.getByTestId('xinetd-args').fill('x\\n}\\nservice evil');
		await done.click();
		await expect(page.getByTestId('xinetd-services-editor').getByRole('alert')).toHaveCount(1);
		await page.getByTestId('xinetd-args').fill('NUCI_XINETD_OK');
		const flags = page.getByTestId('xinetd-flags');
		await flags.getByLabel('NODELAY').check();
		await page.getByTestId('xinetd-ipv6').check();
		await expect(flags.getByLabel('NODELAY')).toBeChecked();
		await page.getByTestId('xinetd-ipv6').uncheck();
		await done.click();
		await expect(page.getByTestId('xinetd-services')).toContainText('tcp 127.0.0.1:19876');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('xinetd-start').click();
		await expect(page.getByTestId('xinetd-stop')).toBeEnabled({ timeout: 15000 });

		const st = await rpc.client.call<XinetdStatus>('nuci.xinetd', 'status');
		expect(st.running).toBe(true);

		expect(await ssh('cat /var/run/xinetd.conf')).toMatch(/flags\s*=\s*NODELAY\s*\n/);

		const probe = await ssh(`
			for _ in $(seq 1 20); do
				nc 127.0.0.1 19876 </dev/null 2>/dev/null && exit 0
				sleep 1
			done
			exit 1
		`);
		expect(probe).toContain('NUCI_XINETD_OK');

		await page.getByTestId('xinetd-stop').click();
		await expect(page.getByTestId('xinetd-start')).toBeEnabled({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/xinetd stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/xinetd
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'xinetd',
	route: 'services/xinetd',
	username: 'nucixinetdview',
	ready: 'xinetd-running',
	control: {
		object: 'nuci.xinetd',
		method: 'service',
		args: { action: 'start' },
	},
});
