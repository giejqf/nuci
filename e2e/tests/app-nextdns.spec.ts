// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-nextdns/src/api';
import { appChecks } from '../lib/app-coverage';
import { startDnsStub } from '../lib/dns-stub';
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

test('NextDNS: staged config, real conditional DNS forwarding, live log view and service/boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.nextdns', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-nextdns-' + Date.now();
	const dnsStub = await startDnsStub({
		'probe.nuci.example': '198.51.100.77',
		'probe.second.example': '198.51.100.78',
	});

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('nextdns-running')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/nextdns '${home}/config'
for c in network firewall uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
uci show dhcp.@dnsmasq[0] | sort > '${home}/dhcp.before'
/etc/init.d/nextdns stop >/dev/null 2>&1 || true
uci set nextdns.main.enabled='0'
uci delete nextdns.main.config 2>/dev/null || true
uci delete nextdns.main.forwarder 2>/dev/null || true
uci -q delete nextdns.main.profile || true
uci -q delete nextdns.main.listen || true
uci set nextdns.main.nuci_unknown='preserved'
uci commit nextdns
# The profile IDs of this test are made up: nothing may reach nextdns.io. Blocking https alone
# is not enough, NextDNS then falls back to plain DNS. Only the stub on the host stays reachable.
nft add table inet nuci_e2e_nextdns
nft 'add chain inet nuci_e2e_nextdns out { type filter hook output priority 0; }'
nft add rule inet nuci_e2e_nextdns out oifname != '{ "lo", "br-lan" }' ip daddr != 10.0.2.2 reject
nft add rule inet nuci_e2e_nextdns out oifname != '{ "lo", "br-lan" }' meta nfproto ipv6 reject
`);

		const switches = await ssh('logread -e "Switching endpoint: [0-9]" | wc -l');
		await login(page, 'services/nextdns');
		await expect(page.getByTestId('nextdns-running')).toBeVisible();

		await page.getByTestId('nextdns-enabled').check();
		await page.getByTestId('nextdns-config').fill('abcdef');
		await page.getByTestId('nextdns-log-queries').check();
		await page.getByTestId('nextdns-cache-size').fill('2MB');
		const fwdInput = page.locator('[data-testid="nextdns-forwarder"] input').last();
		await fwdInput.fill('nuci.example=resolver.nuci.example');
		await fwdInput.blur();
		await expect(page.getByTestId('nextdns-forwarder').getByRole('alert')).toBeVisible();
		await fwdInput.fill(`nuci.example=10.0.2.2:${dnsStub.port}`);
		await fwdInput.press('Enter');
		const profiles = page.getByTestId('nextdns-profile').getByRole('textbox');
		await profiles.last().fill('192.168.10.0/24=fedcba');
		await profiles.last().press('Enter');

		await apply();
		await page.getByTestId('nextdns-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('nextdns-running')).toContainText('Running');

		// Real DNS resolution through NextDNS (on its active listener port) to local stub.
		const lookup = (name: string, address: string) =>
			ssh(`set -eu
n=0
while [ "$n" -lt 20 ]; do
	port="$(netstat -ulnp 2>/dev/null | awk '/nextdns/ && ($4 ~ /:534[24]$/ || $4 ~ /:53$/) { sub(/^.*:/, "", $4); print $4; exit }')"
	if [ -n "$port" ]; then
		out="$(nslookup -type=A -port="$port" '${name}' 127.0.0.1 2>&1 || true)"
		if printf '%s' "$out" | grep -q '${address}'; then
			printf '%s\n' "$out"
			exit 0
		fi
	fi
	n=$((n + 1))
	sleep 1
done
echo "LOOKUP_FAILED port=$port" >&2
netstat -ulnp | grep -E '53|nextdns' >&2 || true
printf '%s\n' "\${out:-}" >&2
exit 1
`);
		expect(await ssh('uci get nextdns.main.nuci_unknown')).toBe('preserved\n');
		expect(await lookup('probe.nuci.example', '198.51.100.77')).toContain('198.51.100.77');

		// A daemon that is stopped while it still sets up the router hangs until procd kills it.
		await expect
			.poll(() => ssh('logread -e "nextdns\\[$(pidof nextdns)\\].*Setting up" | wc -l'), {
				timeout: slow(30000),
			})
			.toBe('1\n');
		await ssh('sleep 5');

		// The running daemon takes over a setting that is applied later.
		await fwdInput.fill(`second.example=10.0.2.2:${dnsStub.port}`);
		await fwdInput.press('Enter');
		await apply();
		expect(await lookup('probe.second.example', '198.51.100.78')).toContain('198.51.100.78');

		expect(await ssh('nextdns config list')).toContain('profile 192.168.10.0/24=fedcba');

		// The log tab shows the start of the daemon and the logged query.
		await page.getByRole('tab', { name: 'Log', exact: true }).click();
		await expect(page.getByTestId('nextdns-log')).toContainText('NextDNS');
		await expect(page.getByTestId('nextdns-log')).toContainText('probe.nuci.example');

		// Without dnsmasq in front, NextDNS needs an address of its own.
		await page.getByRole('tab', { name: 'Settings', exact: true }).click();
		await expect(page.getByTestId('nextdns-listen')).toHaveCount(0);
		await page.getByTestId('nextdns-setup-router').click();
		await page.getByTestId('nextdns-listen').fill('127.0.0.1');
		await page.getByTestId('nextdns-listen').blur();
		await expect(page.getByTestId('nextdns-listen')).toHaveAttribute('aria-invalid', 'true');
		await page.getByTestId('nextdns-listen').fill('127.0.0.1:5344');
		await page.getByTestId('nextdns-cache-size').fill('0');
		await page.getByTestId('nextdns-cache-size').blur();
		await apply();
		expect(await lookup('probe.second.example', '198.51.100.78')).toContain(':5344');

		// Exercise boot and stop controls.
		await page.getByTestId('nextdns-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('nextdns-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('nextdns-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
		expect(await ssh('logread -e "Switching endpoint: [0-9]" | wc -l')).toBe(switches);
	} finally {
		await dnsStub.close();
		await ssh(`set -eu
/etc/init.d/nextdns stop >/dev/null 2>&1 || true
nft delete table inet nuci_e2e_nextdns 2>/dev/null || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/nextdns; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
if [ -f '${home}/dhcp.before' ]; then uci show dhcp.@dnsmasq[0] | sort > '${home}/dhcp.after' && cmp -s '${home}/dhcp.before' '${home}/dhcp.after'; fi
/etc/init.d/nextdns ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/nextdns start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'nextdns',
	route: 'services/nextdns',
	username: 'nucinextdnsview',
	ready: 'nextdns-running',
	control: { object: 'nuci.nextdns', method: 'service', args: { action: 'restart' } },
	config: { name: 'nextdns', section: 'main', option: 'log_queries', value: '1' },
});
