// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-olsr/src/api';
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

test('OLSR: staged config, live jsoninfo interface/HNA telemetry, plugin setup and service/boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.olsr', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-olsr-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('olsr-olsrd-running')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/olsrd '${home}/olsrd'
cp -p /etc/config/olsrd6 '${home}/olsrd6'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/olsrd stop >/dev/null 2>&1 || true
uci set olsrd.procd.nuci_unknown='preserved'
uci commit olsrd
`);

		await login(page, 'network/olsr');
		await expect(page.getByTestId('olsr-olsrd-running')).toBeVisible();

		// General settings: olsrd refuses its whole configuration for one bad value.
		await page.getByRole('tab', { name: 'IPv4 settings', exact: true }).click();
		await page.getByTestId('olsr-willingness').fill('4');
		await page.getByTestId('olsr-fib-metric').selectOption('correct');
		await page.getByTestId('olsr-pollrate').fill('1');
		await page.getByTestId('olsr-pollrate').blur();
		await expect(page.getByText('Enter a number with a decimal point')).toBeVisible();
		await page.getByTestId('olsr-pollrate').fill('0.1');
		await page.getByTestId('olsr-pollrate').blur();

		// Add the lan interface.
		await page.getByRole('tab', { name: 'Interfaces', exact: true }).click();
		await page.getByTestId('olsr-olsrd-ifaces-add').click();
		await page.getByTestId('olsr-olsrd-ifaces-done').click();
		await expect(page.getByTestId('olsr-olsrd-ifaces-editor')).toBeVisible();
		await page
			.getByTestId('olsr-iface-net')
			.getByRole('checkbox', { name: 'lan', exact: true })
			.check();
		await page.getByTestId('olsr-olsrd-ifaces-done').click();
		await expect(page.getByTestId('olsr-olsrd-ifaces').locator('tbody tr')).toHaveCount(2);
		await expect(page.getByTestId('olsr-olsrd-ifaces')).toContainText('lan');

		// Announce a network; an address inside it is refused.
		await page.getByRole('tab', { name: 'Announced networks', exact: true }).click();
		await page.getByTestId('olsr-olsrd-hna-add').click();
		await page.getByTestId('olsr-hna-net').fill('10.22.0.7');
		await page.getByTestId('olsr-olsrd-hna-done').click();
		await expect(page.getByTestId('olsr-olsrd-hna-editor')).toContainText(
			'This is an address inside the network.',
		);
		await page.getByTestId('olsr-hna-net').fill('10.22.0.0');
		await page.getByTestId('olsr-olsrd-hna-done').click();
		await expect(page.getByTestId('olsr-olsrd-hna')).toContainText('10.22.0.0');

		// Add the jsoninfo plugin; the dialog proposes its port and client.
		await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
		await page.getByTestId('olsr-olsrd-plugins-add').click();
		await page.getByTestId('olsr-plug-lib').selectOption('olsrd_jsoninfo.so.1.1');
		await expect(page.getByTestId('olsr-plug-port')).toHaveValue('9090');
		await expect(page.getByTestId('olsr-plug-accept')).toHaveValue('127.0.0.1');
		await page.getByTestId('olsr-olsrd-plugins-done').click();
		await expect(page.getByTestId('olsr-olsrd-plugins')).toContainText('jsoninfo');

		// The stock olsrd6 configuration would run a second IPv4 daemon.
		await page.getByTestId('olsr-olsrd6-fix-version').click();
		await expect(page.getByTestId('olsr-olsrd6-ip-version')).toHaveCount(0);

		await apply();

		// Start olsrd and see br-lan among the live interfaces.
		await page.getByTestId('olsr-olsrd-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).v4.running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('olsr-olsrd-running')).toContainText('Running');

		await page.getByRole('tab', { name: 'Mesh', exact: true }).click();
		await expect(page.getByTestId('olsr-live-ifaces')).toContainText('br-lan', {
			timeout: slow(20000),
		});
		await expect(page.getByTestId('olsr-live-hna')).toContainText('10.22.0.0/24');

		const check = await ssh(`set -eu
[ "$(uci get olsrd.procd.nuci_unknown)" = "preserved" ]
[ "$(uci get olsrd6.@olsrd[0].IpVersion)" = 6 ]
grep -q 'Willingness 4' /var/etc/olsrd.conf
grep -q 'FIBMetric "correct"' /var/etc/olsrd.conf
grep -q 'Pollrate 0.1' /var/etc/olsrd.conf
grep -q '10.22.0.0 255.255.255.0' /var/etc/olsrd.conf
grep -q 'olsrd_jsoninfo.so.1.1' /var/etc/olsrd.conf
echo "OLSR_OK"
`);
		expect(check).toContain('OLSR_OK');

		// Exercise boot enable/disable and stop controls.
		await page.getByTestId('olsr-olsrd-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).v4.enabled).toBe(false);
		await page.getByTestId('olsr-olsrd-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).v4.enabled).toBe(true);
		await page.getByTestId('olsr-olsrd-stop').click();
		await page.getByTestId('olsr-stop-confirm').click();
		await waitJob();
		await expect.poll(async () => (await status()).v4.running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/olsrd stop >/dev/null 2>&1 || true
if [ -f '${home}/olsrd' ]; then cp -p '${home}/olsrd' /etc/config/olsrd; fi
if [ -f '${home}/olsrd6' ]; then cp -p '${home}/olsrd6' /etc/config/olsrd6; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/olsrd ${initial.v4.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.v4.running ? '/etc/init.d/olsrd start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'olsr',
	route: 'network/olsr',
	username: 'nuciolsrview',
	ready: 'olsr-olsrd-running',
	control: {
		object: 'nuci.olsr',
		method: 'service',
		args: { target: 'olsrd', action: 'restart' },
	},
	config: { name: 'olsrd', section: '@olsrd[0]', option: 'Willingness', value: '3' },
});
