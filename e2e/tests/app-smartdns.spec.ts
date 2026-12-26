// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { SmartdnsStatus } from '../../apps/nuci-app-smartdns/src/api';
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

test('SmartDNS: staged server/upstream settings, address.conf editor, live DNS resolution on port 6053 and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<SmartdnsStatus>('nuci.smartdns', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-smartdns-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job?.running ?? false, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job?.rc ?? 0).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('smartdns-running')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/smartdns '${home}/config'
[ -f /etc/smartdns/address.conf ] && cp -p /etc/smartdns/address.conf '${home}/address.conf' || true
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/smartdns stop >/dev/null 2>&1 || true
uci set smartdns.@smartdns[0].enabled='0'
uci set smartdns.@smartdns[0].nuci_unknown='preserved'
uci commit smartdns
`);

		await login(page, 'services/smartdns');
		await expect(page.getByTestId('smartdns-enabled')).toBeVisible();

		// Switched off in its settings, the init script starts nothing.
		await expect(page.getByTestId('smartdns-switched-off')).toBeVisible();
		await expect(page.getByTestId('smartdns-start')).toBeDisabled();

		// Configure SmartDNS on port 6053 WITHOUT auto-modifying dnsmasq
		await page.getByTestId('smartdns-enabled').click();
		await page.getByTestId('smartdns-auto-dnsmasq').click();
		await page.getByTestId('smartdns-server-name').fill('nuci-smartdns');
		await page.getByTestId('smartdns-port').fill('6053');

		// Add local upstream server
		await page.getByRole('tab', { name: 'Upstream servers' }).click();
		await page.getByTestId('smartdns-servers-add').click();
		const done = page.getByTestId('smartdns-servers-done');
		await page.getByTestId('smartdns-server-label').fill('local-dns');
		await page.getByTestId('smartdns-server-address').fill('127.0.0.1:53');
		await done.click();
		await expect(page.getByTestId('smartdns-servers-editor').getByRole('alert')).toBeVisible();
		await page.getByTestId('smartdns-server-address').fill('127.0.0.1');
		await page.getByTestId('smartdns-server-port').fill('53');
		await done.click();
		await expect(page.getByTestId('smartdns-servers')).toContainText('127.0.0.1:53');

		await apply();
		await expect(page.getByTestId('smartdns-switched-off')).toHaveCount(0);

		// Edit /etc/smartdns/address.conf with a deterministic static A record
		await page.getByRole('tab', { name: 'Files' }).click();
		await page.getByTestId('smartdns-file').selectOption('address');
		await expect(page.getByTestId('smartdns-file-save')).toBeDisabled();
		await page
			.getByTestId('smartdns-file-editor')
			.fill('address /nuci.smartdns.test/10.99.88.77\n');
		await page.getByTestId('smartdns-file-save').click();
		await expect(page.getByTestId('smartdns-file-save')).toBeDisabled();

		// Restart/start real smartdns and verify live UDP DNS query on 127.0.0.1:6053
		await page.getByTestId('smartdns-restart').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(true);

		// BusyBox nslookup only asks port 53: a private dnsmasq on 127.0.0.2
		// passes the question on to SmartDNS over UDP.
		const dnsAns = await ssh(`set -eu
dnsmasq -C /dev/null -R -h -z -a 127.0.0.2 -p 53 -S 127.0.0.1#6053 -c 0 -x '${home}/dnsmasq.pid'
trap 'kill "$(cat '${home}/dnsmasq.pid')"' EXIT
for _ in $(seq 1 20); do
	nslookup -type=a nuci.smartdns.test 127.0.0.2 && exit 0
	sleep 1
done
exit 1`);
		expect(dnsAns).toMatch(/Address(?: 1)?: 10\.99\.88\.77\b/);

		// An emptied file is saved too, so the record can be taken back.
		await page.getByTestId('smartdns-file-editor').fill('');
		await page.getByTestId('smartdns-file-save').click();
		await expect(page.getByTestId('smartdns-file-save')).toBeDisabled();
		expect(await ssh('wc -c < /etc/smartdns/address.conf')).toBe('0\n');

		const uciDump = await ssh('uci show smartdns');
		expect(uciDump).toContain("nuci_unknown='preserved'");
		expect(uciDump).toContain("port='6053'");

		// Boot toggle & stop
		const bootBtn = page.getByTestId(initial.enabled ? 'smartdns-disable' : 'smartdns-enable');
		await bootBtn.click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(!initial.enabled);

		await page.getByTestId('smartdns-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/smartdns stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/smartdns; fi
if [ -f '${home}/address.conf' ]; then cp -p '${home}/address.conf' /etc/smartdns/address.conf; else rm -f /etc/smartdns/address.conf; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/smartdns ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/smartdns start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'smartdns',
	route: 'services/smartdns',
	username: 'nucisdnsview',
	ready: 'smartdns-running',
	control: { object: 'nuci.smartdns', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{
			object: 'nuci.smartdns',
			method: 'write_file',
			args: { name: 'custom', content: '# denied\n' },
		},
	],
	config: {
		name: 'smartdns',
		section: '@smartdns[0]',
		option: 'port',
		value: '6054',
	},
});
