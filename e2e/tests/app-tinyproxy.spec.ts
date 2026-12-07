// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TinyproxyStatus } from '../../apps/nuci-app-tinyproxy/src/api';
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

test('Tinyproxy: enable and stage port 8898, start proxy, verify live HTTP proxy & parsed stats page', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/tinyproxy');
	try {
		await ssh('/etc/init.d/tinyproxy stop >/dev/null 2>&1 || true');

		await login(page, 'services/tinyproxy');
		await expect(page.getByTestId('tinyproxy-enabled')).toBeVisible();

		// Enable tinyproxy and set listen port 8898 via host UCI apply bar.
		if (!(await page.getByTestId('tinyproxy-enabled').isChecked())) {
			await page.getByTestId('tinyproxy-enabled').check();
		}
		await page.getByTestId('tinyproxy-port').fill('8898');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		// Start tinyproxy via UI and verify live stats parsed from http://127.0.0.1:8898/.
		await page.getByTestId('tinyproxy-start').click();
		await expect(page.getByTestId('tinyproxy-stop')).toBeVisible({ timeout: 15000 });
		await page.getByTestId('tinyproxy-refresh').click();
		await expect(page.getByTestId('tinyproxy-stats')).toBeVisible({ timeout: 10000 });

		const st = await rpc.client.call<TinyproxyStatus>('nuci.tinyproxy', 'status');
		expect(st.running).toBe(true);
		expect(st.port).toBe(8898);
		expect(st.stats.length).toBeGreaterThan(0);

		// Send a real HTTP proxy request through Tinyproxy on 127.0.0.1:8898.
		const probe = await ssh(`
			python3 -c '
import socket
s = socket.create_connection(("127.0.0.1", 8898), timeout=3)
s.sendall(b"GET http://127.0.0.1/nuci/ HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n")
resp = s.recv(4096).decode("latin1", "replace")
s.close()
assert "HTTP/1." in resp, resp
print("TINYPROXY_OK")
'
		`);
		expect(probe).toContain('TINYPROXY_OK');

		// Stop tinyproxy via UI.
		await page.getByTestId('tinyproxy-stop').click();
		await expect(page.getByTestId('tinyproxy-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/tinyproxy stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/tinyproxy
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'tinyproxy',
	route: 'services/tinyproxy',
	username: 'nucitpview',
	ready: 'tinyproxy-refresh',
	control: {
		object: 'nuci.tinyproxy',
		method: 'service',
		args: { action: 'start' },
	},
});
