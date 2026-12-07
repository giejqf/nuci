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
		await page.getByTestId('xinetd-new-name').fill('nuci_echo');
		await page.getByTestId('xinetd-add-service').click();
		await expect(page.getByTestId('xinetd-port-0')).toBeVisible();

		await page.getByTestId('xinetd-bind-0').fill('127.0.0.1');
		await page.getByTestId('xinetd-port-0').fill('19876');
		await page.getByTestId('xinetd-server-0').fill('/bin/echo');
		await page.getByTestId('xinetd-args-0').fill('NUCI_XINETD_OK');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('xinetd-start').click();
		await expect(page.getByTestId('xinetd-stop')).toBeVisible({ timeout: 15000 });

		const st = await rpc.client.call<XinetdStatus>('nuci.xinetd', 'status');
		expect(st.running).toBe(true);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(20):
    try:
        s = socket.create_connection(("127.0.0.1", 19876), timeout=2)
        data = s.recv(1024).decode("latin1", "replace")
        s.close()
        if "NUCI_XINETD_OK" in data:
            print("XINETD_SOCKET_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.4)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('XINETD_SOCKET_OK');

		await page.getByTestId('xinetd-stop').click();
		await expect(page.getByTestId('xinetd-start')).toBeVisible({ timeout: 15000 });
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
	ready: 'xinetd-refresh',
	control: {
		object: 'nuci.xinetd',
		method: 'service',
		args: { action: 'start' },
	},
});
