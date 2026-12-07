// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TorStatus } from '../../apps/nuci-app-tor/src/api';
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

test('Tor: custom torrc editor, hidden service UCI staging, start Tor and verify live SOCKS5 port', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origTor = await ssh('cat /etc/config/tor');
	const origHs = await ssh('cat /etc/config/tor-hs');
	try {
		await ssh('/etc/init.d/tor stop >/dev/null 2>&1 || true; rm -f /etc/tor/torrc_custom');

		await login(page, 'services/tor');
		await expect(page.getByTestId('tor-refresh')).toBeVisible();

		// Add a hidden service via UI.
		await page.getByTestId('tor-new-hs-input').fill('nuci_lab');
		await page.getByTestId('tor-add-hs').click();

		// Switch to Tor Configuration, include torrc_custom, write custom SocksPort 9055.
		await page.getByRole('tab', { name: 'Tor Configuration' }).click();
		await page.getByTestId('tor-include-custom').click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('tor-custom-editor').fill('SocksPort 127.0.0.1:9055\n');
		await page.getByTestId('tor-custom-save').click();
		await expect(page.getByText('Saved /etc/tor/torrc_custom')).toBeVisible({ timeout: 10000 });

		// Start Tor via UI and verify live SOCKS5 listener on 127.0.0.1:9055.
		await page.getByTestId('tor-start').click();
		await expect(page.getByTestId('tor-stop')).toBeVisible({ timeout: 20000 });

		const st = await rpc.client.call<TorStatus>('nuci.tor', 'status');
		expect(st.running).toBe(true);

		const probe = await ssh(`
			grep -q '/etc/tor/torrc_custom' /tmp/torrc
			python3 -c '
import socket, time
for _ in range(20):
    try:
        s = socket.create_connection(("127.0.0.1", 9055), timeout=2)
        s.sendall(b"\\x05\\x01\\x00")
        resp = s.recv(2)
        s.close()
        if resp == b"\\x05\\x00":
            print("SOCKS5_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.5)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('SOCKS5_OK');

		await page.getByTestId('tor-stop').click();
		await expect(page.getByTestId('tor-start')).toBeVisible({ timeout: 20000 });
	} finally {
		await ssh(`
			/etc/init.d/tor stop >/dev/null 2>&1 || true
			rm -f /etc/tor/torrc_custom
			cat <<'EOF_TOR' > /etc/config/tor
${origTor}EOF_TOR
			cat <<'EOF_HS' > /etc/config/tor-hs
${origHs}EOF_HS
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'tor',
	route: 'services/tor',
	username: 'nucitorview',
	ready: 'tor-refresh',
	control: {
		object: 'nuci.tor',
		method: 'service',
		args: { action: 'start', target: 'tor' },
	},
	extraDenied: [{ object: 'nuci.tor', method: 'write_custom', args: { content: '# denied\n' } }],
});
