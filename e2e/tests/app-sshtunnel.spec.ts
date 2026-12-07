// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { SshTunnelStatus } from '../../apps/nuci-app-sshtunnel/src/api';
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

test('SSH Tunnels: generate ED25519 key, configure server + local tunnel, verify live HTTP over SSH tunnel', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/sshtunnel');
	const origAuth = await ssh('cat /etc/dropbear/authorized_keys 2>/dev/null || true');
	try {
		await ssh(`
			/etc/init.d/sshtunnel stop >/dev/null 2>&1 || true
			rm -f /root/.ssh/id_nuci_e2e /root/.ssh/id_nuci_e2e.pub
		`);

		await login(page, 'services/sshtunnel');
		await expect(page.getByTestId('sshtunnel-refresh')).toBeVisible();

		// 1. Generate a fresh ED25519 key via the UI (public key only displayed).
		await page.getByRole('tab', { name: 'SSH Keys' }).click();
		await page.getByTestId('sshtunnel-key-input').fill('id_nuci_e2e');
		await page.getByTestId('sshtunnel-key-generate').click();
		await expect(page.getByTestId('sshtunnel-keys-table')).toContainText('id_nuci_e2e', {
			timeout: 10000,
		});
		await expect(page.getByTestId('sshtunnel-keys-table')).toContainText('ssh-ed25519');

		// Authorize the newly generated public key for loopback SSH to Dropbear.
		await ssh('cat /root/.ssh/id_nuci_e2e.pub >> /etc/dropbear/authorized_keys');

		// 2. Add a server pointing to 127.0.0.1:22 with that key.
		await page.getByRole('tab', { name: 'Servers' }).click();
		await page.getByTestId('sshtunnel-server-input').fill('loopback');
		await page.getByTestId('sshtunnel-server-add').click();
		await page.getByTestId('server-hostname-loopback').fill('127.0.0.1');
		await page.getByTestId('server-identity-loopback').selectOption('/root/.ssh/id_nuci_e2e');

		// 3. Add a Local Tunnel forwarding 127.0.0.1:18088 -> 127.0.0.1:80.
		await page.getByRole('tab', { name: 'Tunnels' }).click();
		await page.getByTestId('sshtunnel-add-local').click();
		await page.getByTestId('tunnelL-localport').fill('18088');

		// Stage and apply via host UCI apply bar.
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		// 4. Start sshtunnel via UI and verify live HTTP traffic passes through 127.0.0.1:18088.
		await page.getByTestId('sshtunnel-start').click();
		await expect(page.getByTestId('sshtunnel-stop')).toBeVisible({ timeout: 15000 });

		const st = await rpc.client.call<SshTunnelStatus>('nuci.sshtunnel', 'status');
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.name === 'loopback' && i.running)).toBe(true);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(25):
    try:
        s = socket.create_connection(("127.0.0.1", 18088), timeout=2)
        s.sendall(b"GET /nuci/ HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n")
        resp = s.recv(4096).decode("latin1", "replace")
        s.close()
        if "HTTP/1." in resp and ("200" in resp or "301" in resp or "302" in resp):
            print("TUNNEL_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.4)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('TUNNEL_OK');

		// Stop sshtunnel via UI.
		await page.getByTestId('sshtunnel-stop').click();
		await expect(page.getByTestId('sshtunnel-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/sshtunnel stop >/dev/null 2>&1 || true
			rm -f /root/.ssh/id_nuci_e2e /root/.ssh/id_nuci_e2e.pub
			cat <<'EOF_UCI' > /etc/config/sshtunnel
${origUci}EOF_UCI
			cat <<'EOF_AUTH' > /etc/dropbear/authorized_keys
${origAuth}EOF_AUTH
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'sshtunnel',
	route: 'services/sshtunnel',
	username: 'nucisshtview',
	ready: 'sshtunnel-refresh',
	control: {
		object: 'nuci.sshtunnel',
		method: 'service',
		args: { action: 'start' },
	},
	extraDenied: [
		{ object: 'nuci.sshtunnel', method: 'generate_key', args: { name: 'id_denied' } },
	],
});
