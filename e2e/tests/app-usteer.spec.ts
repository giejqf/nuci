// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { UsteerStatus } from '../../apps/nuci-app-usteer/src/api';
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

/** Without a wireless lab there is neither an access point nor a station. */
const RADIOS = `[ -e /sys/class/ieee80211/phy1 ] && ip netns list >/dev/null 2>&1 &&
	[ -d /sys/module/veth ] && echo yes || echo no`;

/**
 * A second usteerd with its own ubus, reached through a veth on br-lan. Its
 * only access point is a stand-in for hostapd that hears the same station.
 */
const PEER = `
	D=/tmp/nuci-usteer-peer
	mkdir -p "$D/ubus"
	cat > "$D/hostapd.uc" <<'EOF_UC'
import { connect } from 'ubus';
import * as uloop from 'uloop';
uloop.init();
const ok = { args: {}, call: (req) => req.reply({}) };
const node = connect().publish('hostapd.wlan1', {
	get_clients: { args: {}, call: (req) => req.reply({ freq: 5180, clients: {} }) },
	get_status: ok, rrm_nr_get_own: ok, rrm_nr_set: ok, bss_mgmt_enable: ok, notify_response: ok, del_client: ok,
});
uloop.interval(1000, () => node.notify('probe', {
	address: '02:00:00:00:01:00', target: '02:00:00:00:77:00', signal: -71, freq: 5180 }));
uloop.run();
EOF_UC
	ip netns add nuciusteer
	ip link add nuciu0 type veth peer name nuciu1 netns nuciusteer
	ip link set nuciu0 master br-lan up
	ip -n nuciusteer addr add 192.168.1.77/24 brd + dev nuciu1
	ip -n nuciusteer link set lo up
	ip -n nuciusteer link set nuciu1 up
	ip netns exec nuciusteer sh -c "
		mount --bind $D/ubus /var/run/ubus
		ubusd & echo \\$! > $D/ubusd.pid
		sleep 1
		ucode $D/hostapd.uc & echo \\$! > $D/hostapd.pid
		usteerd & echo \\$! > $D/usteerd.pid
		sleep 2
		ubus call usteer set_config '{\\"interfaces\\":[\\"nuciu1\\"]}'
	" </dev/null >"$D/log" 2>&1
`;
const PEER_STOP = `
	for f in /tmp/nuci-usteer-peer/*.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null; done
	ip netns del nuciusteer 2>/dev/null
	ip link del nuciu0 2>/dev/null
	rm -rf /tmp/nuci-usteer-peer
`;

test('usteer: changed settings reach the running daemon, wrong ones never leave the page', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/usteer');
	const active = async () =>
		(await rpc.client.call<UsteerStatus>('nuci.usteer', 'status')).active_config;
	try {
		await ssh('/etc/init.d/usteer start >/dev/null 2>&1 || true');

		await login(page, 'network/usteer');
		await expect(page.getByTestId('usteer-running')).toHaveText('Running', {
			timeout: 15000,
		});

		await page.getByRole('tab', { name: 'Roaming' }).click();
		const minSnr = page.getByTestId('usteer-min_snr');
		await minSnr.fill('strong');
		await minSnr.blur();
		await expect(page.getByRole('alert')).toHaveCount(1);
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await minSnr.fill('-72');
		await page.getByTestId('usteer-aggressiveness').selectOption('2');
		await page
			.getByTestId('usteer-mac-levels')
			.getByRole('textbox')
			.fill('02:00:00:00:01:00,1');
		await page.getByTestId('usteer-mac-levels').getByRole('textbox').press('Enter');
		await page.getByRole('tab', { name: 'General' }).click();
		await page.getByTestId('usteer-debug-level').selectOption('3');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		const expected = {
			debug_level: 3,
			min_snr: -72,
			aggressiveness: 2,
			aggressiveness_mac_list: ['02:00:00:00:01:00,1'],
		};
		await expect.poll(active, { timeout: 15000 }).toMatchObject(expected);

		// The same values after a restart from the page.
		const pid = async () =>
			(await rpc.client.call<UsteerStatus>('nuci.usteer', 'status')).instances[0]?.pid;
		const before = await pid();
		await page.getByTestId('usteer-restart').click();
		await expect
			.poll(async () => ((await pid()) ?? before) !== before, { timeout: 15000 })
			.toBe(true);
		await expect.poll(active, { timeout: 15000 }).toMatchObject(expected);
	} finally {
		await ssh(`
			cat <<'EOF_UCI' > /etc/config/usteer
${origUci}EOF_UCI
			/etc/init.d/usteer restart >/dev/null 2>&1 || true
		`);
		await rpc.session.logout();
	}
});

test('usteer: shows a real station and what another router hears of it', async ({ page }) => {
	test.skip((await ssh(RADIOS)).trim() !== 'yes', 'needs the wireless lab and veth');
	const origWireless = await ssh('cat /etc/config/wireless');
	const origNetwork = await ssh('cat /etc/config/network');
	try {
		await ssh(`
			${PEER_STOP}
			uci batch <<'EOF_BATCH'
set network.nucista=interface
set network.nucista.proto='none'
set wireless.radio0.disabled='0'
set wireless.radio1.disabled='0'
set wireless.radio1.band='2g'
set wireless.radio1.channel='6'
set wireless.default_radio0=wifi-iface
set wireless.default_radio0.device='radio0'
set wireless.default_radio0.network='lan'
set wireless.default_radio0.mode='ap'
set wireless.default_radio0.ssid='NuCI usteer'
set wireless.default_radio0.encryption='none'
set wireless.default_radio0.disabled='0'
set wireless.default_radio1=wifi-iface
set wireless.default_radio1.device='radio1'
set wireless.default_radio1.network='nucista'
set wireless.default_radio1.mode='sta'
set wireless.default_radio1.ssid='NuCI usteer'
set wireless.default_radio1.encryption='none'
set wireless.default_radio1.disabled='0'
commit network
commit wireless
EOF_BATCH
			/etc/init.d/network reload
			/etc/init.d/usteer start >/dev/null 2>&1
			${PEER}
		`);

		await login(page, 'network/usteer');
		const aps = page.getByTestId('usteer-aps');
		const here = aps.getByRole('row').filter({ hasText: 'This router' });
		await expect(here).toContainText('NuCI usteer', { timeout: 60000 });
		await expect(here).toContainText('6 (2.4 GHz)');
		const there = aps.getByRole('row').filter({ hasText: '192.168.1.77' });
		await expect(there).toContainText('wlan1', { timeout: 30000 });
		await expect(there).toContainText('36 (5 GHz)');
		await expect(page.getByTestId('usteer-peers')).toContainText('192.168.1.77');

		await page.getByRole('tab', { name: 'Clients' }).click();
		const station = page
			.getByTestId('usteer-clients')
			.getByRole('row')
			.filter({ hasText: '02:00:00:00:01:00' });
		await expect(station.filter({ hasText: 'This router' })).toContainText('Connected', {
			timeout: 60000,
		});
		await expect(station.filter({ hasText: '192.168.1.77' })).toContainText('In range');
		await expect(station.filter({ hasText: '192.168.1.77' })).toContainText('-71 dBm');
	} finally {
		await ssh(`
			${PEER_STOP}
			cat <<'EOF_UCI' > /etc/config/wireless
${origWireless}EOF_UCI
			cat <<'EOF_UCI' > /etc/config/network
${origNetwork}EOF_UCI
			/etc/init.d/network reload
			/etc/init.d/usteer restart >/dev/null 2>&1 || true
		`);
	}
});

appChecks({
	id: 'usteer',
	route: 'network/usteer',
	username: 'nuciusteerview',
	ready: 'usteer-running',
	control: {
		object: 'nuci.usteer',
		method: 'service',
		args: { action: 'restart' },
	},
});
