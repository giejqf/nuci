// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { RustdeskStatus } from '../../apps/nuci-app-rustdesk-server/src/api';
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

test('RustDesk Server: staged hbbs/hbbr config, procd lifecycle, public key display & regeneration, logs and boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<RustdeskStatus>('nuci.rustdesk-server', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-rustdesk-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job?.running ?? false, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job?.rc ?? 0).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('rustdesk-start')).toBeVisible();
	}

	try {
		// Install harmless temporary hbbs/hbbr test stubs on ports-lab (OpenWrt 25.12 has no upstream binary package).
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/rustdesk-server '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/rustdesk-server stop >/dev/null 2>&1 || true
rm -rf /etc/rustdesk
cat <<'STUB' > /usr/bin/hbbs
#!/bin/sh
if [ "$1" = "--version" ]; then echo "hbbs-stub 1.1.14"; exit 0; fi
if [ ! -f ./id_ed25519.pub ]; then
	tok="NUCI_PUB_$(date +%s)_$$"
	echo "PRIVATE_DO_NOT_LEAK" > ./id_ed25519
	echo "$tok" > ./id_ed25519.pub
fi
logger -t hbbs "rustdesk hbbs stub started args=$*"
exec sleep 300
STUB
cat <<'STUB' > /usr/bin/hbbr
#!/bin/sh
if [ "$1" = "--version" ]; then echo "hbbr-stub 1.1.14"; exit 0; fi
logger -t hbbr "rustdesk hbbr stub started args=$*"
exec sleep 300
STUB
chmod 755 /usr/bin/hbbs /usr/bin/hbbr
uci set rustdesk-server.@rustdesk-server[0].nuci_unknown='preserved'
uci commit rustdesk-server
`);

		await login(page, 'services/rustdesk-server');
		await expect(page.getByTestId('rustdesk-row-hbbs')).toContainText('hbbs-stub 1.1.14');

		// Configure HBBS and HBBR
		await expect(page.getByTestId('rustdesk-start')).toBeDisabled();
		await page.getByTestId('rustdesk-hbbs-enabled').check();
		await page.getByTestId('rustdesk-server-key').fill('not a key');
		await expect(page.getByText('Enter a base64 key')).toBeVisible();
		await page.getByTestId('rustdesk-server-key').fill('_');
		await page.getByTestId('rustdesk-server-port').fill('21126');
		await page.getByTestId('rustdesk-server-mask').fill('192.168.1.0/24');
		await page.getByTestId('rustdesk-server-log').selectOption('info');

		await page.getByRole('tab', { name: 'Relay server' }).click();
		await page.getByTestId('rustdesk-hbbr-enabled').check();
		await page.getByTestId('rustdesk-relay-port').fill('21127');

		await apply();

		const uciDump = await ssh('uci show rustdesk-server');
		expect(uciDump).toContain("enabled='1'");
		expect(uciDump).toContain("enabled_relay='1'");
		expect(uciDump).toContain("server_port='21126'");
		expect(uciDump).toContain("relay_port='21127'");
		expect(uciDump).toContain("server_key='_'");
		expect(uciDump).toContain("nuci_unknown='preserved'");

		// Start service via UI and check live procd instances & generated public key
		await page.getByTestId('rustdesk-start').click();
		await waitJob();
		await expect.poll(async () => (await status()).hbbs.running).toBe(true);
		await expect.poll(async () => (await status()).hbbr.running).toBe(true);
		await expect(page.getByTestId('rustdesk-row-hbbs')).toContainText('Running');
		await expect(page.getByTestId('rustdesk-pubkey')).toBeVisible();
		await expect(page.getByTestId('rustdesk-ports')).toContainText('21125');

		const pub1 = (await page.getByTestId('rustdesk-pubkey').textContent())?.trim() ?? '';
		expect(pub1).toMatch(/^NUCI_PUB_/);
		expect(pub1).not.toContain('PRIVATE_DO_NOT_LEAK');

		// Regenerate keypair and verify a new public key appears
		await page.getByTestId('rustdesk-regen-btn').click();
		await page.getByTestId('rustdesk-regen-confirm').click();
		await waitJob();
		await expect
			.poll(async () => {
				const st = await status();
				return st.key.public_key;
			})
			.not.toBe(pub1);

		// Logs tab displays hbbs/hbbr syslog entries
		await page.getByRole('tab', { name: 'Log' }).click();
		await expect(page.getByTestId('rustdesk-logs-output')).toContainText('rustdesk hbbs stub');
		expect(await ssh('ls -l /etc/rustdesk/id_ed25519')).toMatch(/^-rw------- /);
		// Applied changes restart the service with the new arguments.
		expect(await ssh('ubus call service list \'{"name":"rustdesk-server"}\'')).toContain(
			'192.168.1.0/24',
		);

		// Boot toggle & stop
		const bootBtn = page.getByTestId(initial.enabled ? 'rustdesk-disable' : 'rustdesk-enable');
		await bootBtn.click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(!initial.enabled);

		await page.getByTestId('rustdesk-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).hbbs.running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/rustdesk-server stop >/dev/null 2>&1 || true
rm -f /usr/bin/hbbs /usr/bin/hbbr
rm -rf /etc/rustdesk
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/rustdesk-server; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/rustdesk-server ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'rustdesk-server',
	route: 'services/rustdesk-server',
	username: 'nucirdview',
	ready: 'rustdesk-running',
	readonlyControls: ['rustdesk-start', 'rustdesk-regen-btn'],
	control: { object: 'nuci.rustdesk-server', method: 'service', args: { action: 'restart' } },
	extraDenied: [{ object: 'nuci.rustdesk-server', method: 'regenerate_key', args: {} }],
	config: {
		name: 'rustdesk-server',
		section: '@rustdesk-server[0]',
		option: 'server_port',
		value: '21116',
	},
});
