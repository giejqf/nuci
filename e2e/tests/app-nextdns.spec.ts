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
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.nextdns', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-nextdns-' + Date.now();
	const dnsPort = 15353;
	const dnsStub = await startDnsStub(dnsPort, { 'probe.nuci.example': '198.51.100.77' });

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('nextdns-ready')).toBeVisible();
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
uci set nextdns.main.nuci_unknown='preserved'
uci commit nextdns
`);

		await login(page, 'services/nextdns');
		await expect(page.getByTestId('nextdns-ready')).toBeVisible();

		await page.getByTestId('nextdns-enabled').check();
		await page.getByTestId('nextdns-config').fill('abcdef');
		await page.getByTestId('nextdns-log-queries').check();
		await page.getByTestId('nextdns-cache-size').fill('2MB');
		const fwdInput = page.locator('[data-testid="nextdns-forwarder"] input').last();
		await fwdInput.fill(`nuci.example=10.0.2.2:${dnsPort}`);
		await page.locator('[data-testid="nextdns-forwarder"] button').last().click();

		await apply();
		await page.getByTestId('nextdns-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('nextdns-running')).toContainText('Running');

		// Real DNS resolution through NextDNS (on its active listener port) to local stub.
		const lookup = await ssh(`set -eu
[ "$(uci get nextdns.main.nuci_unknown)" = "preserved" ]
n=0
while [ "$n" -lt 20 ]; do
	port="$(netstat -ulnp 2>/dev/null | awk '/nextdns/ && ($4 ~ /:5342$/ || $4 ~ /:53$/) { sub(/^.*:/, "", $4); print $4; exit }')"
	if [ -n "$port" ]; then
		out="$(nslookup -type=A -port="$port" probe.nuci.example 127.0.0.1 2>&1 || true)"
		if printf '%s' "$out" | grep -q '198.51.100.77'; then
			printf '%s\n' "$out"
			exit 0
		fi
	fi
	n=$((n + 1))
	sleep 1
done
echo "LOOKUP_FAILED port=$port" >&2
netstat -ulnp | grep -E '53|nextdns' >&2 || true
printf '%s\n' "$out" >&2
exit 1
`);
		expect(lookup).toContain('198.51.100.77');

		// Logs tab displays bounded NextDNS log entries including startup and logged query.
		await page.getByRole('tab', { name: 'Logs', exact: true }).click();
		await expect(page.getByTestId('nextdns-log-output')).toContainText('NextDNS');
		await expect(page.getByTestId('nextdns-log-output')).toContainText('probe.nuci.example');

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
	} finally {
		await dnsStub.close();
		await ssh(`set -eu
/etc/init.d/nextdns stop >/dev/null 2>&1 || true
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
	ready: 'nextdns-ready',
	control: { object: 'nuci.nextdns', method: 'service', args: { action: 'restart' } },
	config: { name: 'nextdns', section: 'main', option: 'log_queries', value: '1' },
});
