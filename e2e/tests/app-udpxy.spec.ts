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

test('udpxy: stage loopback instance on port 4023, start udpxy, verify live /status HTTP page', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/udpxy');
	try {
		await ssh('/etc/init.d/udpxy stop >/dev/null 2>&1 || true');

		await login(page, 'services/udpxy');
		await expect(page.getByTestId('udpxy-port-0')).toBeVisible();

		await page.getByTestId('udpxy-enabled-0').check();
		await page.getByTestId('udpxy-bind-0').fill('127.0.0.1');
		await page.getByTestId('udpxy-port-0').fill('4023');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('udpxy-start').click();
		await expect(page.getByTestId('udpxy-stop')).toBeVisible({ timeout: 15000 });

		const st = await rpc.client.call<UdpxyStatus>('nuci.udpxy', 'status');
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.running)).toBe(true);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(20):
    try:
        s = socket.create_connection(("127.0.0.1", 4023), timeout=2)
        s.sendall(b"GET /status HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n")
        resp = s.recv(4096).decode("latin1", "replace")
        s.close()
        if "200" in resp and "udpxy" in resp.lower():
            print("UDPXY_HTTP_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.4)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('UDPXY_HTTP_OK');

		await page.getByTestId('udpxy-stop').click();
		await expect(page.getByTestId('udpxy-start')).toBeVisible({ timeout: 15000 });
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
	ready: 'udpxy-refresh',
	control: {
		object: 'nuci.udpxy',
		method: 'service',
		args: { action: 'start' },
	},
});
