// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TransmissionStatus } from '../../apps/nuci-app-transmission/src/api';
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

test('Transmission: enable & stage RPC port 9092, start daemon, verify live X-Transmission-Session-Id HTTP response', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/transmission');
	try {
		await ssh('/etc/init.d/transmission stop >/dev/null 2>&1 || true');

		await login(page, 'services/transmission');
		await expect(page.getByTestId('transmission-enabled')).toBeVisible();

		// Enable transmission and stage RPC port 9092.
		if (!(await page.getByTestId('transmission-enabled').isChecked())) {
			await page.getByTestId('transmission-enabled').check();
		}
		await page.getByRole('tab', { name: 'RPC & Web UI' }).click();
		await page.getByTestId('transmission-rpc-port').fill('9092');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		// Start transmission via UI and probe live RPC HTTP endpoint.
		await page.getByTestId('transmission-start').click();
		await expect(page.getByTestId('transmission-stop')).toBeVisible({ timeout: 20000 });

		const st = await rpc.client.call<TransmissionStatus>('nuci.transmission', 'status');
		expect(st.running).toBe(true);
		expect(st.rpc_port).toBe(9092);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(20):
    try:
        s = socket.create_connection(("127.0.0.1", 9092), timeout=2)
        s.sendall(b"GET /transmission/rpc HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n")
        resp = s.recv(4096).decode("latin1", "replace")
        s.close()
        if "X-Transmission-Session-Id" in resp or "409" in resp:
            print("TRANSMISSION_RPC_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.5)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('TRANSMISSION_RPC_OK');

		await page.getByTestId('transmission-stop').click();
		await expect(page.getByTestId('transmission-start')).toBeVisible({ timeout: 20000 });
	} finally {
		await ssh(`
			/etc/init.d/transmission stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/transmission
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'transmission',
	route: 'services/transmission',
	username: 'nucitrview',
	ready: 'transmission-refresh',
	control: {
		object: 'nuci.transmission',
		method: 'service',
		args: { action: 'start' },
	},
});
