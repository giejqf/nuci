// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TravelmateStatus } from '../../apps/nuci-app-travelmate/src/api';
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
			timeout: slow(60000),
		},
	);
	child.child.stdin?.end(script);
	const { stdout } = await child;
	return stdout;
}

test('Travelmate: set up the uplink interface, scan, add a network and connect to it', async ({
	page,
}) => {
	test.setTimeout(slow(420000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<TravelmateStatus>('nuci.travelmate', 'status');
	const radios = Object.keys(await rpc.uci.getAll('wireless')).filter((n) => /^radio/.test(n));
	test.skip(radios.length < 2, 'needs two radios (provision.sh --wireless)');
	const [clientRadio, apRadio] = radios;
	const home = `/tmp/nuci-e2e-travelmate-${Date.now()}`;
	const ssid = 'NuCI Hotel';
	const key = 'hotel-guest-key';
	try {
		// The second radio plays the hotel: an access point with DHCP, and behind its
		// bridge a web server in a namespace of its own (travelmate checks through the
		// station device, so an address of the router itself would not do).
		await ssh(`set -e
[ -x /usr/libexec/ip-full ] || apk add -q ip-full
umask 077
mkdir -m 700 '${home}'
/etc/init.d/travelmate enabled && touch '${home}/boot' || true
/etc/init.d/travelmate stop >/dev/null 2>&1 || true
/etc/init.d/travelmate enable
for c in travelmate wireless network firewall dhcp; do cp -p "/etc/config/$c" '${home}/'; done
uci -q delete travelmate.global.trm_iface || true
while uci -q delete travelmate.@uplink[0]; do :; done
uci set travelmate.global.trm_enabled=0
uci set travelmate.global.nuci_unknown=preserved
uci set network.nuci_hotel=interface
uci set network.nuci_hotel.proto=static
uci set network.nuci_hotel.device=br-hotel
uci set network.nuci_hotel_dev=device
uci set network.nuci_hotel_dev.name=br-hotel
uci set network.nuci_hotel_dev.type=bridge
uci set network.nuci_hotel_dev.bridge_empty=1
uci set network.nuci_hotel.ipaddr=10.77.0.1/24
uci set dhcp.nuci_hotel=dhcp
uci set dhcp.nuci_hotel.interface=nuci_hotel
uci set dhcp.nuci_hotel.start=100
uci set dhcp.nuci_hotel.limit=50
uci add_list firewall.@zone[0].network=nuci_hotel
for s in $(uci show wireless | sed -n "s/^wireless\\.\\([A-Za-z0-9_]*\\)=wifi-iface$/\\1/p"); do uci delete "wireless.$s"; done
uci set wireless.${clientRadio}.disabled=0
uci set wireless.${apRadio}.disabled=0
uci set wireless.nuci_hotel=wifi-iface
uci set wireless.nuci_hotel.device=${apRadio}
uci set wireless.nuci_hotel.mode=ap
uci set wireless.nuci_hotel.ssid='${ssid}'
uci set wireless.nuci_hotel.encryption=psk2
uci set wireless.nuci_hotel.key='${key}'
uci set wireless.nuci_hotel.network=nuci_hotel
uci commit
/etc/init.d/network reload
/etc/init.d/firewall reload >/dev/null 2>&1
/etc/init.d/dnsmasq restart >/dev/null 2>&1
for i in $(seq 30); do [ -d /sys/class/net/br-hotel ] && break; sleep 1; done
echo 1 > /proc/sys/net/ipv4/conf/br-hotel/arp_ignore
ip netns add nuci-hotel
ip link add hotel0 type veth peer name hotel1
ip link set hotel1 netns nuci-hotel
ip link set hotel0 master br-hotel up
ip -n nuci-hotel addr add 10.77.0.5/24 dev hotel1
ip -n nuci-hotel link set hotel1 up
ip netns exec nuci-hotel uhttpd -p 10.77.0.5:80 -h /www >/dev/null 2>&1 </dev/null
`);
		await expect
			.poll(() => ssh('iwinfo | grep "ESSID: .NuCI Hotel" || true'), { timeout: slow(60000) })
			.toContain(ssid);

		// 1. Without an interface it cannot start; the page offers to create one.
		await login(page, 'services/travelmate');
		await expect(page.getByTestId('travelmate-no-iface')).toBeVisible();
		await expect(page.getByTestId('travelmate-start')).toBeDisabled();
		await page.getByTestId('travelmate-setup-open').click();
		await page.getByTestId('travelmate-setup-name').fill('bad-name');
		await page.getByTestId('travelmate-setup-done').click();
		await expect(page.getByTestId('travelmate-setup').getByRole('alert')).toBeVisible();
		await page.getByTestId('travelmate-setup-name').fill('trm_wwan');
		await expect(page.getByTestId('travelmate-setup-zone')).toHaveValue('wan');
		await page.getByTestId('travelmate-setup-done').click();

		// 2. Check for internet access on the hotel's web server, nothing outside the lab.
		await page.getByRole('tab', { name: 'Settings' }).click();
		await expect(page.getByTestId('travelmate-iface')).toHaveValue('trm_wwan');
		await expect(page.getByTestId('travelmate-enabled')).toBeChecked();
		await page.getByTestId('travelmate-captive-url').fill('http://10.77.0.5/nuci/');

		// 3. Find the network and add it.
		await page.getByRole('tab', { name: 'Uplinks' }).click();
		await page.getByTestId('travelmate-scan').click();
		await page.getByTestId(`travelmate-scan-${ssid}`).click({ timeout: slow(60000) });
		await expect(page.getByTestId('travelmate-uplink-ssid')).toHaveValue(ssid);
		await expect(page.getByTestId('travelmate-uplink-radio')).toHaveValue(clientRadio!);
		await expect(page.getByTestId('travelmate-uplink-encryption')).toHaveValue('psk2');
		await page.getByTestId('travelmate-uplink-key').fill('short');
		await page.getByTestId('travelmate-uplink-done').click();
		const editor = page.getByTestId('travelmate-uplink-editor');
		await expect(editor.getByRole('alert')).toBeVisible();
		await page.getByTestId('travelmate-uplink-key').fill(key);
		await page.getByTestId('travelmate-uplink-done').click();
		await expect(editor).toBeHidden();
		const row = page.getByTestId('travelmate-uplinks').getByRole('row', { name: /NuCI Hotel/ });
		await expect(row).toContainText('WPA2');

		// Everything is staged for the host's rollback protocol, nothing is on the router yet.
		expect(await ssh('uci show network; uci show travelmate')).not.toContain('trm_wwan');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(150000) });
		const saved = await ssh('uci show travelmate; uci show network; uci show wireless');
		expect(saved).toContain("travelmate.global.trm_iface='trm_wwan'");
		expect(saved).toContain("travelmate.global.nuci_unknown='preserved'");
		expect(saved).toContain("network.trm_wwan.proto='dhcp'");
		expect(saved).toContain("network.trm_wwan6.device='@trm_wwan'");
		expect(saved).toContain("wireless.trm_uplink1.mode='sta'");

		// 4. Travelmate connects to it, and the page shows what it reports.
		const newestStart = async () =>
			(
				await ssh(
					"logread -e trm- | sed -n 's/.*instance started .*, \\(pid: [0-9]*\\)$/\\1/p'",
				)
			)
				.trim()
				.split('\n')
				.at(-1)!;
		const earlier = await newestStart();
		await page.getByTestId('travelmate-restart').click();
		const runtime = page.getByTestId('travelmate-runtime');
		await expect(runtime).toContainText(ssid, { timeout: slow(120000) });
		await expect(runtime).toContainText('Connected', { timeout: slow(60000) });
		await expect(runtime).toContainText('10.77.0.0');
		await expect(row).toContainText('In use');
		expect(await ssh('ifstatus trm_wwan')).toContain('"address": "10.77.0.');
		const live = await status();
		expect(live).toMatchObject({ running: true, active: true, iface: 'trm_wwan' });
		expect(JSON.stringify(live)).not.toContain(key);

		await page.getByRole('tab', { name: 'Log' }).click();
		// Travelmate's interface trigger may replace the instance before it logs "connected to
		// uplink", so look for the start of this run's instance, not for that line.
		const started = await newestStart();
		expect(started).toMatch(/^pid: \d+$/);
		expect(started).not.toBe(earlier);
		await expect(page.getByTestId('travelmate-log')).toContainText(started, {
			timeout: slow(30000),
		});

		await page.getByTestId('travelmate-stop').click();
		await expect(page.getByTestId('travelmate-start')).toBeEnabled({ timeout: slow(30000) });
		await expect(runtime).toHaveCount(0);
		await expect(
			rpc.client.call('nuci.travelmate', 'service', { action: 'start\nreboot' }),
		).rejects.toThrow();
	} finally {
		await ssh(`
/etc/init.d/travelmate stop >/dev/null 2>&1 || true
for pid in $(ip netns pids nuci-hotel 2>/dev/null); do kill "$pid"; done
ip netns del nuci-hotel 2>/dev/null || true
ip link del hotel0 2>/dev/null || true
[ -d '${home}' ] || exit 0
for c in travelmate wireless network firewall dhcp; do cp -p "${home}/$c" /etc/config/; done
[ -e '${home}/boot' ] || /etc/init.d/travelmate disable
/etc/init.d/network reload
/etc/init.d/firewall reload >/dev/null 2>&1
/etc/init.d/dnsmasq restart >/dev/null 2>&1
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'travelmate',
	route: 'services/travelmate',
	username: 'nucitrmview',
	ready: 'travelmate-uplinks',
	readonlyControls: [
		'travelmate-start',
		'travelmate-setup-open',
		'travelmate-uplink-add',
		'travelmate-scan',
	],
	control: {
		object: 'nuci.travelmate',
		method: 'service',
		args: { action: 'start' },
	},
	config: { name: 'travelmate', section: 'global', option: 'trm_enabled', value: '1' },
});
