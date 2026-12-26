// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { SshTunnelStatus } from '../../apps/nuci-app-sshtunnel/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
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

test('SSH tunnels: generate a key, configure a server and a local forwarding, verify live HTTP through SSH', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<SshTunnelStatus>('nuci.sshtunnel', 'status');
	const origUci = await ssh('cat /etc/config/sshtunnel');
	const origAuth = await ssh('cat /etc/dropbear/authorized_keys 2>/dev/null || true');
	const origHosts = await ssh('cat /root/.ssh/known_hosts 2>/dev/null || true');
	const initial = await status();
	try {
		await ssh(`
			/etc/init.d/sshtunnel stop >/dev/null 2>&1 || true
			rm -f /root/.ssh/id_nuci_e2e /root/.ssh/id_nuci_e2e.pub
		`);

		await login(page, 'services/sshtunnel');
		await expect(page.getByTestId('sshtunnel-start')).toBeVisible();

		// 1. Generate a fresh ED25519 key; only its public part is shown.
		await page.getByRole('tab', { name: 'Keys' }).click();
		await page.getByTestId('sshtunnel-key-new').click();
		await page.getByTestId('sshtunnel-key-name').fill('../bad');
		await page.getByTestId('sshtunnel-key-generate').click();
		await expect(page.getByTestId('sshtunnel-key-dialog').getByRole('alert')).toBeVisible();
		await page.getByTestId('sshtunnel-key-name').fill('id_nuci_e2e');
		await page.getByTestId('sshtunnel-key-generate').click();
		const shown = page.getByTestId('sshtunnel-key-shown');
		await expect(shown).toContainText('ssh-ed25519 ');
		await expect(shown).toContainText('/root/.ssh/id_nuci_e2e');
		await shown.getByRole('button', { name: 'Close' }).click();
		const key = page.getByTestId('sshtunnel-keys').getByRole('row', { name: /id_nuci_e2e/ });
		await expect(key).toContainText('ssh-ed25519');
		// The installed client can read what the page generated for it.
		await expect(key).toContainText('Usable');
		const listed = (await status()).keys.find((k) => k.name === 'id_nuci_e2e');
		expect(listed?.public_key).toMatch(/^ssh-ed25519 /);
		expect(JSON.stringify(await status())).not.toContain('PRIVATE KEY');

		// Authorize the newly generated public key for loopback SSH to Dropbear.
		await ssh(
			`printf '%s\\n' '${listed!.public_key}' >> /etc/dropbear/authorized_keys; chmod 600 /etc/dropbear/authorized_keys`,
		);

		// 2. Add a server pointing to 127.0.0.1:22 with that key.
		await page.getByRole('tab', { name: 'Servers' }).click();
		await page.getByTestId('sshtunnel-servers-add').click();
		const serverEditor = page.getByTestId('sshtunnel-servers-editor');
		await page.getByTestId('sshtunnel-servers-name').fill('nuci-loop');
		await page.getByTestId('sshtunnel-servers-done').click();
		// A name with a hyphen, and no address yet.
		await expect(serverEditor.getByRole('alert')).toHaveCount(2);
		await page.getByTestId('sshtunnel-servers-name').fill('loopback');
		await page.getByTestId('sshtunnel-hostname').fill('127.0.0.1');
		await page.getByTestId('sshtunnel-identity').selectOption('/root/.ssh/id_nuci_e2e');
		await page.getByTestId('sshtunnel-servers-done').click();
		await expect(serverEditor).toBeHidden();
		await expect(page.getByTestId('sshtunnel-servers')).toContainText('root@127.0.0.1:22');

		// 3. Add a local forwarding 127.0.0.1:18088 -> 127.0.0.1:80.
		await page.getByRole('tab', { name: 'Tunnels' }).click();
		await page.getByTestId('sshtunnel-local-add').click();
		await page.getByTestId('sshtunnel-tunnel-server').selectOption('loopback');
		await page.getByTestId('sshtunnel-localport').fill('18088');
		await page.getByTestId('sshtunnel-remoteport').fill('80');
		await page.getByTestId('sshtunnel-local-done').click();
		await expect(page.getByTestId('sshtunnel-local')).toContainText('127.0.0.1:18088');
		expect(await ssh('uci -q show sshtunnel')).not.toContain('loopback');

		// Stage and apply via host UCI apply bar.
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(60000) });

		// 4. Start sshtunnel via UI and verify live HTTP traffic passes through 127.0.0.1:18088.
		await page.getByTestId('sshtunnel-start').click();
		await expect(page.getByTestId('sshtunnel-stop')).toBeEnabled({ timeout: slow(15000) });
		await page.getByRole('tab', { name: 'Servers' }).click();
		await expect(
			page.getByTestId('sshtunnel-servers').getByRole('row', { name: /loopback/ }),
		).toContainText('Running');

		const st = await status();
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.name === 'loopback' && i.running)).toBe(true);
		await expect
			.poll(
				() =>
					ssh(
						'wget -q -T 3 -O - http://127.0.0.1:18088/nuci/ 2>/dev/null | head -c 2000 || true',
					),
				{ timeout: slow(30000) },
			)
			.toContain('<title>NuCI');

		// Without the tunnel the port is closed again.
		await page.getByTestId('sshtunnel-stop').click();
		await expect(page.getByTestId('sshtunnel-start')).toBeEnabled({ timeout: slow(15000) });
		await expect
			.poll(() =>
				ssh('wget -q -T 3 -O /dev/null http://127.0.0.1:18088/nuci/ || echo closed'),
			)
			.toContain('closed');

		// Values with a second line are refused, not cut at the first one.
		for (const [method, args] of [
			['generate_key', { name: 'id_a\nid_b' }],
			['service', { action: 'start\nreboot' }],
		] as const)
			await expect(rpc.client.call('nuci.sshtunnel', method, args)).rejects.toThrow();
	} finally {
		await ssh(`
			/etc/init.d/sshtunnel stop >/dev/null 2>&1 || true
			rm -f /root/.ssh/id_nuci_e2e /root/.ssh/id_nuci_e2e.pub
			cat <<'EOF_UCI' > /etc/config/sshtunnel
${origUci}EOF_UCI
			cat <<'EOF_AUTH' > /etc/dropbear/authorized_keys
${origAuth}EOF_AUTH
			cat <<'EOF_HOSTS' > /root/.ssh/known_hosts
${origHosts}EOF_HOSTS
			[ -s /etc/dropbear/authorized_keys ] || rm -f /etc/dropbear/authorized_keys
			[ -s /root/.ssh/known_hosts ] || rm -f /root/.ssh/known_hosts
			${initial.running ? '/etc/init.d/sshtunnel start >/dev/null 2>&1' : ':'}
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'sshtunnel',
	route: 'services/sshtunnel',
	username: 'nucisshtview',
	ready: 'sshtunnel-servers',
	readonlyControls: ['sshtunnel-start', 'sshtunnel-servers-add'],
	control: {
		object: 'nuci.sshtunnel',
		method: 'service',
		args: { action: 'start' },
	},
	extraDenied: [
		{ object: 'nuci.sshtunnel', method: 'generate_key', args: { name: 'id_denied' } },
	],
});
