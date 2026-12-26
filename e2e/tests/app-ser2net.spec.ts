// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Ser2netStatus } from '../../apps/nuci-app-ser2net/src/api';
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

test('ser2net: staged controlport/defaults/proxy/LED config, live TCP control port query and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Ser2netStatus>('nuci.ser2net', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-ser2net-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job?.running ?? false, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job?.rc ?? 0).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('ser2net-start')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/ser2net '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/ser2net stop >/dev/null 2>&1 || true
uci set ser2net.global.nuci_unknown='preserved'
uci commit ser2net
`);

		await login(page, 'services/ser2net');
		// Edit the first port. An invalid number or a used one is refused.
		const ports = page.getByTestId('ser2net-ports');
		await ports.locator('tbody tr').first().getByRole('button', { name: /^Edit/ }).click();
		await page.getByTestId('ser2net-port-enabled').check();
		await page.getByTestId('ser2net-device').fill('/etc/passwd');
		await page.getByTestId('ser2net-port').fill('70000');
		await page.getByTestId('ser2net-ports-done').click();
		await expect(page.getByTestId('ser2net-ports-editor').getByRole('alert')).toHaveCount(2);
		await page.getByTestId('ser2net-device').fill('/dev/ttyAMA0');
		await page.getByTestId('ser2net-port').fill('5055');
		await page.getByTestId('ser2net-ports-done').click();
		await expect(ports.locator('tbody tr').first()).toContainText('5055');

		// Only on a router with LEDs: the lab has none without the uleds module.
		const led = initial.leds[0];
		if (led) {
			await page.getByRole('tab', { name: 'LEDs' }).click();
			await page.getByTestId('ser2net-leds-add').click();
			await page.getByTestId('ser2net-leds-name').fill('tx_test');
			await page.getByTestId('ser2net-led-device').selectOption(led);
			await page.getByTestId('ser2net-led-duration').fill('35');
			await page.getByTestId('ser2net-leds-done').click();
		}

		// Control port on 127.0.0.1:2022 and another default speed. The number
		// of the port above is taken.
		await page.getByRole('tab', { name: 'Settings' }).click();
		await page.getByTestId('ser2net-control-enabled').check();
		await page.getByTestId('ser2net-control-host').fill('127.0.0.1');
		await page.getByTestId('ser2net-control-port').fill('5055');
		await expect(
			page.getByText('Another enabled port already uses this number.'),
		).toBeVisible();
		await page.getByTestId('ser2net-control-port').fill('2022');
		await page.getByTestId('ser2net-speed').selectOption('57600');

		await apply();

		const uciDump = await ssh('uci show ser2net');
		expect(uciDump).toContain("ser2net.global.nuci_unknown='preserved'");
		expect(uciDump).toContain("port='2022'");
		expect(uciDump).toContain("speed='57600'");
		expect(uciDump).toContain("port='5055'");
		if (led) expect(uciDump).toContain("ser2net.tx_test.duration='35'");

		// Start real ser2net and verify live admin control port responds to 'showport'
		await page.getByTestId('ser2net-start').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(true);

		const yaml = await ssh('cat /tmp/ser2net.yaml');
		expect(yaml).toContain('accepter: tcp,127.0.0.1,2022');
		expect(yaml).toContain('5055');
		if (led) expect(yaml).toContain('duration: 35');

		const ctlOut = await ssh(`
			for _ in $(seq 1 20); do
				out=$( (printf 'showshortport\\r\\n'; sleep 2) | nc 127.0.0.1 2022 2>/dev/null)
				case "$out" in *5055*) echo "$out"; exit 0 ;; esac
				sleep 1
			done
			exit 1
		`);
		expect(ctlOut).toContain('5055');

		// Boot toggle & stop
		const bootBtn = page.getByTestId(initial.enabled ? 'ser2net-disable' : 'ser2net-enable');
		await bootBtn.click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(!initial.enabled);

		await page.getByTestId('ser2net-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/ser2net stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/ser2net; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/ser2net ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/ser2net start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'ser2net',
	route: 'services/ser2net',
	username: 'nuciser2view',
	ready: 'ser2net-running',
	control: { object: 'nuci.ser2net', method: 'service', args: { action: 'restart' } },
	config: {
		name: 'ser2net',
		section: 'global',
		option: 'enabled',
		value: '0',
	},
});
