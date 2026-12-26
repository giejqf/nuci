// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, unlink, rmdir, writefile } from 'fs';
import { test, eq, here, done } from 'harness';
import { uci_stub, ubus_stub } from 'stubs';
import { interfaces, dnsmasq_features, platform, status, report, service } from 'nuci.app.pbr';
import { JOBS, RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-pbr/rpcd/test/fixtures';
// Recorded on the 25.12.7 armsr lab (pbr 1.2.4-r4, dnsmasq without nftset).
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

test('interfaces: uplinks, wan-named, tunnels and listed ones; not LAN, loopback, servers or disabled', () => {
	eq(interfaces(ctx('root', {})), [ 'wan', 'wg0', 'vpn', 'ignore' ]);
	eq(interfaces(ctx('root', { ipv6_enabled: '1' })), [ 'wan', 'wan6', 'wg0', 'vpn', 'ignore' ]);
	// A listed name that is no network interface (xray_1080) comes last.
	eq(interfaces(ctx('root', { supported_interface: [ 'extra', 'xray_1080' ] })),
		[ 'wan', 'wg0', 'vpn', 'extra', 'ignore', 'xray_1080' ]);
	eq(interfaces(ctx('root', { ignored_interface: [ 'wg0', 'vpn' ] })), [ 'wan', 'ignore' ]);
	// An explicit entry wins over the ignore list; a list written as one string works too.
	eq(interfaces(ctx('root', { supported_interface: 'wgserver', ignored_interface: [ 'wgserver' ] })),
		[ 'wan', 'wg0', 'wgserver', 'vpn', 'ignore' ]);
	// A running service knows best.
	eq(interfaces(ctx('root', { supported_interface: 'new' }), [ 'wan', 'tor', 'ignore' ]),
		[ 'wan', 'tor', 'ignore', 'new' ]);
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

test('status: published run data, messages and pbr\'s own running test', () => {
	let s = status(ctx('root', { enabled: '1' }, { [NFT]: 'table inet fw4 { chain pbr_prerouting { } }\n' }));

	eq([ s.installed, s.version, s.enabled, s.boot, s.running ], [ true, '1.2.4-r4', true, true, true ]);
	eq(map(s.gateways, g => [ g.name, g.device_ipv4, g.gateway_ipv4, g.default, g.table_id, g.mark ]), [
		[ 'wan', 'eth1', '10.0.2.2', true, '256', '0x010000' ],
		[ 'wan6', '', '10.0.2.2', false, '256', '0x010000' ],
		[ 'vpn_office_amsterdam', 'pbrv0', '10.99.0.2', false, '257', '0x020000' ],
	]);
	eq(s.warnings[0], { code: 'warningResolverNotSupported', info: '' });
	// pbr pads some details with a blank.
	eq(s.warnings[1].info, 'interface:vpn_office_amsterdam; device:pbrv0');
	eq(s.errors[0], { code: 'errorFailedToResolve', info: 'conference-room-television-second-floor.lan' });
	eq(s.interfaces, [ 'wan', 'wan6', 'vpn_office_amsterdam', 'ignore' ]);
	eq(s.job, { name: 'pbr', running: false });

	// Lock file present but the chain gone: not running, no stale gateways.
	s = status(ctx('root', { enabled: '1' }, { [NFT]: '' }));
	eq([ s.running, s.gateways ], [ false, [] ]);
	eq(s.interfaces, [ 'wan', 'wg0', 'vpn', 'ignore' ]);

	// Nothing installed.
	s = status(ctx('empty', {}, {}));
	eq([ s.installed, s.version, s.enabled, s.boot, s.running ], [ false, null, false, false, false ]);
});

test('report: a detached job, its output without colours and bounded', () => {
	let root = mkdtemp('/tmp/nuci-pbr-test-XXXXXX');
	let dir = root + JOBS + '/pbr-report';
	let spawned = [];
	let c = { root, spawn: (argv) => { push(spawned, argv); return 0; } };

	eq(report(c, false), { running: false, output: '', truncated: false });
	eq(spawned, []);
	report(c, true);
	eq(spawned, [ [ RUNNER, 'pbr-report', '/etc/init.d/pbr', 'status', '-d' ] ]);

	mkdir(root + '/tmp');
	mkdir(root + JOBS);
	mkdir(dir);
	writefile(dir + '/rc', '0');
	writefile(dir + '/log', '\u001b[0;32m[ok]\u001b[0m ' + REPORT);

	let r = report(c, false);
	eq([ r.running, r.truncated, substr(r.output, 0, 5) ], [ false, false, '[ok] ' ]);
	eq(index(r.output, 'pbr_prerouting') > 0, true);
	eq(index(r.output, '\u001b'), -1);

	let line = 'a line of a very long report\n';
	let text = '';
	while (length(text) <= 131072)
		text += line;
	writefile(dir + '/log', text);
	r = report(c, false);
	eq([ length(r.output), r.truncated ], [ 131072, true ]);

	unlink(dir + '/log');
	unlink(dir + '/rc');
	rmdir(dir);
	rmdir(root + JOBS);
	rmdir(root + '/tmp');
	rmdir(root);
});

test('service: fixed command lines per action, nothing else', () => {
	let spawned = [];
	let c = ctx('empty', {}, {}, spawned);

	service(c, 'stop');
	eq(spawned, [ [ RUNNER, 'pbr', '/etc/init.d/pbr', 'stop' ] ]);
	service(c, 'enable');
	eq(spawned[1][2], '/bin/sh');
	eq(spawned[1][4], '/sbin/uci set pbr.config.enabled=1 && /sbin/uci commit pbr && /etc/init.d/pbr enable');
	// Starting turns pbr's own switch on, without adding a start at boot.
	service(c, 'start');
	eq(index(spawned[2][4], '/etc/init.d/pbr disable; /sbin/uci set pbr.config.enabled=1') > 0, true);
	eq(substr(spawned[2][4], -22), ' /etc/init.d/pbr start');
	for (let bad in [ 'kill', 'start; reboot', 'start\nreboot', 'constructor', '', null ])
		eq(service(c, bad), 2);
	eq(length(spawned), 3);
});

done();
