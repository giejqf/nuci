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
import { slow } from '../lib/timing';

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

test('Tor: onion service, custom torrc, live SOCKS5 port and a refused configuration', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<TorStatus>('nuci.tor', 'status');
	const initial = await status();
	const origTor = await ssh('cat /etc/config/tor');
	const origHs = await ssh('cat /etc/config/tor-hs');

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(60000) });
	}
	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
	}

	try {
		// Nothing of this test may leave the lab.
		await ssh(`set -eu
/etc/init.d/tor stop >/dev/null 2>&1 || true
rm -f /etc/tor/torrc_custom
nft add table inet nuci_e2e_tor
nft 'add chain inet nuci_e2e_tor out { type filter hook output priority filter; }'
nft add rule inet nuci_e2e_tor out meta skuid tor oifname != lo drop
`);

		await login(page, 'services/tor');
		await expect(page.getByTestId('tor-running')).toContainText('Stopped', {
			timeout: slow(15000),
		});

		// An onion service: Tor would refuse all of its configuration for a bad port.
		await page.getByTestId('tor-onions-add').click();
		await page.getByTestId('tor-onion-name').fill('nuci_lab');
		const ports = page.getByTestId('tor-onion-ports');
		await ports.getByRole('textbox').last().fill('443;unix:/var/run/web.sock');
		await page.getByTestId('tor-onions-done').click();
		await expect(page.getByTestId('tor-onions-editor')).toContainText('Enter a port');
		await ports.getByRole('textbox').last().fill('8080;80');
		await ports.getByRole('button', { name: 'Add entry', exact: true }).click();
		await page.getByTestId('tor-onions-done').click();
		await expect(page.getByTestId('tor-onions')).toContainText('80 → 127.0.0.1:8080');

		// A SOCKS port of our own from the custom file.
		await page.getByTestId('tor-use-custom').check();
		await apply();
		await page.getByTestId('tor-custom').fill('SocksPort 127.0.0.1:9055');
		await page.getByTestId('tor-custom-save').click();
		await expect(page.getByTestId('tor-custom-save')).toBeDisabled({ timeout: slow(10000) });

		await page.getByTestId('tor-start').click();
		await expect(page.getByTestId('tor-running')).toContainText('Running', {
			timeout: slow(40000),
		});
		await waitJob();
		expect((await status()).running).toBe(true);
		expect((await status()).job.rc).toBe(0);

		const probe = await ssh(`set -eu
grep -q '%include /etc/tor/torrc_custom' /tmp/torrc
grep -q '^HiddenServicePort 80 127.0.0.1:8080$' /var/run/tor/torrc_generated
i=0
while [ $i -lt 20 ]; do
	reply=$( (printf '\\005\\001\\000'; sleep 1) | nc 127.0.0.1 9055 2>/dev/null | hexdump -e '2/1 "%02x"') || true
	[ "$reply" = 0500 ] && { echo SOCKS5_OK; break; }
	i=$((i + 1)); sleep 1
done
`);
		expect(probe).toContain('SOCKS5_OK');

		// The address that Tor made for the service.
		const onion = (await ssh('cat /etc/tor/hidden_service/nuci_lab/hostname')).trim();
		expect(onion).toMatch(/^[a-z2-7]{56}\.onion$/);
		await expect(page.getByTestId('tor-address-nuci_lab')).toHaveText(onion, {
			timeout: slow(15000),
		});

		// Tor does not follow changes: the page says so and restarts it.
		await expect(page.getByTestId('tor-pending')).toHaveCount(0);
		await page.getByTestId('tor-custom').fill('SocksPort 127.0.0.1:9055\nNoSuchOption 1\n');
		await page.getByTestId('tor-custom-save').click();
		await page.getByTestId('tor-pending-restart').click({ timeout: slow(15000) });
		await expect(page.getByTestId('tor-errors')).toContainText('NoSuchOption', {
			timeout: slow(40000),
		});
		await expect(page.getByTestId('tor-running')).toContainText('Stopped', {
			timeout: slow(15000),
		});

		// procd tries again for a while: with the file repaired, Tor may come back by
		// itself. Otherwise it needs the button.
		await page.getByTestId('tor-custom').fill('SocksPort 127.0.0.1:9055\n');
		await page.getByTestId('tor-custom-save').click();
		await expect(page.getByTestId('tor-custom-save')).toBeDisabled({ timeout: slow(10000) });
		await expect(async () => {
			const button = page.getByTestId('tor-start');
			if (await button.isEnabled()) await button.click({ timeout: 2000 });
			await expect(page.getByTestId('tor-running')).toContainText('Running', {
				timeout: 5000,
			});
		}).toPass({ timeout: slow(40000) });
		// Neither the old error nor a restart that already happened is reported.
		await expect(page.getByTestId('tor-errors')).toHaveCount(0, { timeout: slow(15000) });
		await expect(page.getByTestId('tor-pending')).toHaveCount(0);

		// tor-hs would start Tor at boot as well: both follow the switch.
		await waitJob();
		await page.getByTestId('tor-disable').click();
		await expect(page.getByTestId('tor-boot')).toContainText('Does not start', {
			timeout: slow(15000),
		});
		expect((await ssh('ls /etc/rc.d')).match(/S\d+tor(-hs)?$/gm)).toBeNull();
		await waitJob();
		await page.getByTestId('tor-enable').click();
		await expect(page.getByTestId('tor-boot')).toContainText('Starts at boot', {
			timeout: slow(15000),
		});
		await waitJob();

		await page.getByTestId('tor-stop').click();
		await expect(page.getByTestId('tor-running')).toContainText('Stopped', {
			timeout: slow(20000),
		});
	} finally {
		await ssh(`
			/etc/init.d/tor stop >/dev/null 2>&1 || true
			/etc/init.d/tor ${initial.enabled ? 'enable' : 'disable'}
			/etc/init.d/tor-hs ${initial.enabled ? 'enable' : 'disable'}
			nft delete table inet nuci_e2e_tor
			rm -rf /etc/tor/torrc_custom /etc/tor/hidden_service/nuci_lab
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
	ready: 'tor-running',
	readonlyControls: ['tor-use-custom', 'tor-start'],
	control: { object: 'nuci.tor', method: 'service', args: { action: 'start' } },
	extraDenied: [{ object: 'nuci.tor', method: 'write_custom', args: { content: '# denied\n' } }],
	config: { name: 'tor', section: 'conf', option: 'default', value: '/etc/tor/torrc' },
});
