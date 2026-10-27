// SPDX-License-Identifier: Apache-2.0
'use strict';

import { readfile } from 'fs';
import { test, eq, here, done } from 'harness';
import { uci_stub, ubus_stub } from 'stubs';
import { interfaces, dnsmasq_features, platform, status, report, service } from 'nuci.app.pbr';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-pbr/rpcd/test/fixtures';
// Recorded on the 25.12.0 armsr lab (pbr 1.2.2-r20, dnsmasq without nftset).
const SERVICE = json(readfile(fixtures + '/service-list.json'));
const REPORT = readfile(fixtures + '/report.txt');
const DNSMASQ = readfile(fixtures + '/dnsmasq-version.txt');
const NFT = '/usr/sbin/nft list chain inet fw4 pbr_prerouting';
const FULL = replace(DNSMASQ, 'no-nftset', 'nftset');

const NETWORK = {
	loopback: { '.type': 'interface', proto: 'static', device: 'lo' },
	lan: { '.type': 'interface', proto: 'static', device: 'br-lan' },
	wan: { '.type': 'interface', proto: 'dhcp', device: 'eth1' },
	wan6: { '.type': 'interface', proto: 'dhcpv6', device: 'eth1' },
	wg0: { '.type': 'interface', proto: 'wireguard' },
	wgserver: { '.type': 'interface', proto: 'wireguard', listen_port: '51820' },
	vpn: { '.type': 'interface', proto: 'none', device: 'tun0' },
	off: { '.type': 'interface', proto: 'wireguard', disabled: '1' },
	extra: { '.type': 'interface', proto: 'static', device: 'pbrv0' },
};

function ctx(root, config, outputs, spawned, network) {
	return {
		root: fixtures + '/' + root,
		ubus: ubus_stub({ 'service.list': (root == 'root') ? SERVICE : {} }),
		uci: uci_stub({
			pbr: { config: { '.type': 'pbr', lan_device: [ 'br-lan' ], ...config } },
			network: network ?? NETWORK,
		}),
		run: (argv) => outputs?.[join(' ', argv)],
		spawn: (argv) => { push(spawned ?? [], argv); return 0; },
	};
}

test('interfaces: wan-named, tunnels and listed ones; not LAN, loopback, servers or disabled', () => {
	eq(interfaces(ctx('root', {})), [ 'wan', 'wg0', 'vpn' ]);
	// IPv6 on: wan6 is the separate IPv6 uplink, not a target.
	eq(interfaces(ctx('root', { ipv6_enabled: '1' })), [ 'wan', 'wg0', 'vpn' ]);
	eq(interfaces(ctx('root', { supported_interface: [ 'extra', 'ghost' ], webui_show_ignore_target: '1' })),
		[ 'wan', 'wg0', 'vpn', 'extra', 'ghost', 'ignore' ]);
	eq(interfaces(ctx('root', { ignored_interface: [ 'wg0', 'vpn' ] })), [ 'wan' ]);
	// An explicit entry wins over the ignore list; a list written as one string works too.
	eq(interfaces(ctx('root', { supported_interface: 'wgserver', ignored_interface: [ 'wgserver' ] })),
		[ 'wan', 'wg0', 'wgserver', 'vpn' ]);
});

test('dnsmasq_features / platform: nftset only in dnsmasq-full builds', () => {
	eq(dnsmasq_features('Dnsmasq version 2.93\nCompile time options: IPv6 UBus no-ipset nftset\n'),
		[ 'IPv6', 'UBus', 'no-ipset', 'nftset' ]);
	eq(dnsmasq_features(''), null);

	let cmd = '/usr/sbin/dnsmasq --version';

	eq(platform(ctx('root', {}, { [cmd]: DNSMASQ })), { nft: true, dnsmasq: true, dnsmasq_nftset: false });
	eq(platform(ctx('root', {}, { [cmd]: FULL })), { nft: true, dnsmasq: true, dnsmasq_nftset: true });
	eq(platform(ctx('empty', {}, {})), { nft: false, dnsmasq: false, dnsmasq_nftset: false });
});

test('status: procd data, gateways, warnings and pbr\'s own running test', () => {
	let s = status(ctx('root', { enabled: '1' }, { [NFT]: 'table inet fw4 { chain pbr_prerouting { } }\n' }));

	eq([ s.installed, s.version, s.enabled, s.boot, s.running ], [ true, '1.2.2-r20', true, true, true ]);
	eq(map(s.gateways, g => [ g.name, g.device_ipv4, g.gateway_ipv4, g.default, g.table_id, g.mark ]), [
		[ 'wan', 'eth1', '10.0.2.2', true, '256', '0x010000' ],
		[ 'pbrtest', 'pbrv0', '10.99.0.1', false, '257', '0x020000' ],
	]);
	eq(s.warnings, [ { code: 'warningResolverNotSupported', info: '' } ]);
	eq(s.errors, []);
	eq(s.interfaces, [ 'wan', 'wg0', 'vpn' ]);
	eq(s.job, { name: 'pbr', running: false });

	// Lock file present but the chain gone: not running, no stale gateways.
	s = status(ctx('root', { enabled: '1' }, { [NFT]: '' }));
	eq([ s.running, s.gateways ], [ false, [] ]);

	// Nothing installed.
	s = status(ctx('empty', {}, {}));
	eq([ s.installed, s.version, s.enabled, s.boot, s.running, s.mode ], [ false, null, false, false, false, null ]);
});

test('report: colours removed, text kept', () => {
	let init = '/etc/init.d/pbr status';
	let r = report({ root: fixtures + '/root', run: (argv) => (join(' ', argv) == init) ? '\u001b[0;32m[ok]\u001b[0m ' + REPORT : null });

	eq(r.truncated, false);
	eq(substr(r.output, 0, 5), '[ok] ');
	eq(index(r.output, 'pbr tables & routing') > 0, true);
	eq(index(r.output, '\u001b'), -1);
	eq(report({ root: fixtures + '/root', run: () => null }), { output: '', truncated: false });
});

test('service: fixed command lines per action, nothing else', () => {
	let spawned = [];
	let c = ctx('empty', {}, {}, spawned);

	service(c, 'restart');
	eq(spawned, [ [ RUNNER, 'pbr', '/etc/init.d/pbr', 'restart' ] ]);
	service(c, 'enable');
	eq(spawned[1][2], '/bin/sh');
	eq(spawned[1][4],
		'/sbin/uci set pbr.config.enabled=1 && /sbin/uci commit pbr && /etc/init.d/pbr enable && /etc/init.d/pbr start');
	eq(service(c, 'kill'), 2);
	eq(service(c, 'start; reboot'), 2);
	eq(service(c, null), 2);
	eq(length(spawned), 2);
});

done();
