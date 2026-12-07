// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { V2rayaStatus } from '../../apps/nuci-app-v2raya/src/api';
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

test('v2raya: stage loopback 127.0.0.1:2018, start v2raya, verify live Web UI HTTP 200', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/v2raya');
	try {
		await ssh('/etc/init.d/v2raya stop >/dev/null 2>&1 || true');

		await login(page, 'services/v2raya');
		await expect(page.getByTestId('v2raya-address')).toBeVisible();

		await page.getByTestId('v2raya-enabled').check();
		await page.getByTestId('v2raya-address').fill('127.0.0.1:2018');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('v2raya-start').click();
		await expect(page.getByTestId('v2raya-stop')).toBeVisible({ timeout: 20000 });

		const st = await rpc.client.call<V2rayaStatus>('nuci.v2raya', 'status');
		expect(st.running).toBe(true);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(25):
    try:
        s = socket.create_connection(("127.0.0.1", 2018), timeout=2)
        s.sendall(b"GET / HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n")
        resp = s.recv(4096).decode("latin1", "replace")
        s.close()
        if "200" in resp:
            print("V2RAYA_HTTP_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.5)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('V2RAYA_HTTP_OK');

		await expect(page.getByTestId('v2raya-webui-link')).toHaveAttribute('href', /:2018\/$/);

		await page.getByTestId('v2raya-stop').click();
		await expect(page.getByTestId('v2raya-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/v2raya stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/v2raya
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'v2raya',
	route: 'services/v2raya',
	username: 'nuciv2rayaview',
	ready: 'v2raya-refresh',
	control: {
		object: 'nuci.v2raya',
		method: 'service',
		args: { action: 'start' },
	},
});
