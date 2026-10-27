// SPDX-License-Identifier: Apache-2.0
'use strict';

import { readfile } from 'fs';
import { test, eq, here, done } from 'harness';
import { uci_stub, ubus_stub } from 'stubs';
import { parse_policies, parse_log, status, service } from 'nuci.app.mwan3';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-mwan3/rpcd/test/fixtures';
// Recorded on the 25.12.0 armsr lab (mwan3 2.12.0, wan on eth1 and wanb on a veth pair).
const SERVICE = json(readfile(fixtures + '/service-list.json'));
const POLICIES = readfile(fixtures + '/mwan3-policies.txt');
const LOG = readfile(fixtures + '/logread.txt');

const CONFIG = {
	mwan3: {
		globals: { '.type': 'globals', mmx_mask: '0x3F00' },
		wan: { '.type': 'interface', enabled: '1', family: 'ipv4', track_ip: [ '10.0.2.2' ] },
		wanb: { '.type': 'interface', enabled: '1', family: 'ipv4', track_ip: [ '10.99.0.1' ] },
		wan6: { '.type': 'interface', enabled: '0', family: 'ipv6' },
		'bad/name': { '.type': 'interface', enabled: '1' },
		balanced: { '.type': 'policy', use_member: [ 'wan_m1', 'wanb_m1' ] },
	},
};

function ctx(root, outputs, ran, spawned) {
	return {
		root: fixtures + '/' + root,
		ubus: ubus_stub({
			'service.list': (root == 'empty') ? {} : SERVICE,
			'network.interface.wan.status': { up: true, uptime: 170 },
			'network.interface.wanb.status': { up: false },
		}),
		uci: uci_stub(CONFIG),
		run: (argv) => { push(ran ?? [], argv); return outputs?.[join(' ', argv)]; },
		spawn: (argv) => { push(spawned ?? [], argv); return 0; },
	};
}

test('parse_policies: members with their share, last-resort words, both families', () => {
	eq(parse_policies(POLICIES), {
		ipv4: [ { name: 'balanced', members: [
			{ interface: 'wanb', percent: 40 }, { interface: 'wan', percent: 60 } ], fallback: null } ],
		ipv6: [ { name: 'balanced', members: [], fallback: 'unreachable' } ],
	});
	eq(parse_policies(null), { ipv4: [], ipv6: [] });
	eq(parse_policies('garbage\n wan (10%)\n'), { ipv4: [], ipv6: [] });
	eq(parse_policies('Current ipv4 policies:\nfast:\n blackhole\nbackup:\n default\n a (100%)\n').ipv4,
		[ { name: 'fast', members: [], fallback: 'blackhole' },
		  { name: 'backup', members: [ { interface: 'a', percent: 100 } ], fallback: 'default' } ]);
});

test('parse_log: syslog prefix split, only mwan3 programs, last lines', () => {
	let l = parse_log(LOG);

	eq(length(l), 14);
	eq(l[2], { time: 'Tue Oct 27 00:46:19 2026', level: 'notice', source: 'mwan3track', text: 'Interface wanb (mwlab0) is online' });
	eq(parse_log('Tue Oct 27 00:46:19 2026 daemon.info dnsmasq[1]: x\nnoise'), []);
});

test('status: tracker files, uptime clock, netifd state and live policies', () => {
	let ran = [];
	let s = status(ctx('root', { '/usr/sbin/mwan3 policies': POLICIES, '/sbin/logread -e mwan3': LOG }, ran));

	eq([ s.enabled, s.running ], [ true, true ]);
	// the section whose name is not a valid interface name is skipped
	eq(map(s.interfaces, i => i.name), [ 'wan', 'wanb', 'wan6' ]);

	let wan = s.interfaces[0];

	eq([ wan.status, wan.tracking, wan.enabled, wan.up, wan.uptime ], [ 'online', 'active', true, true, 170 ]);
	// uptime 481.64 s, ONLINE stamp 293 s
	eq([ wan.online, wan.offline, wan.score, wan.lost, wan.turn ], [ 188, 0, 10, 0, 38 ]);
	eq(wan.targets, [ { ip: '10.0.2.2', state: 'up', latency: null, loss: null } ]);
	eq([ s.interfaces[1].up, s.interfaces[1].uptime ], [ false, 0 ]);

	// disabled interface without track_ip and without state files
	eq([ s.interfaces[2].status, s.interfaces[2].tracking, s.interfaces[2].enabled, s.interfaces[2].family ],
		[ 'unknown', 'disabled', false, 'ipv6' ]);
	eq(s.policies.ipv4[0].members[1], { interface: 'wan', percent: 60 });
	eq(map(ran, a => a[0]), [ '/usr/sbin/mwan3', '/sbin/logread' ]);
	eq(length(s.log), 14);
});

test('status: a paused tracker of a disabled interface, mwan3 stopped', () => {
	let s = status(ctx('root-down', { '/usr/sbin/mwan3 policies': POLICIES }));
	let b = s.interfaces[1];

	// the fixture's service list still has the tracker running (STARTED 0 = paused)
	eq([ b.status, b.tracking, b.online, b.offline ], [ 'disabled', 'paused', 0, 163 ]);
	eq(s.enabled, false);

	let ran = [];

	s = status(ctx('empty', {}, ran));
	eq([ s.enabled, s.running ], [ false, false ]);
	eq(map(s.interfaces, i => [ i.name, i.status, i.tracking ]),
		[ [ 'wan', 'unknown', 'down' ], [ 'wanb', 'unknown', 'down' ], [ 'wan6', 'unknown', 'disabled' ] ]);
	// no policies without running rules: `mwan3 policies` is not even called
	eq(s.policies, { ipv4: [], ipv6: [] });
	eq(map(ran, a => a[0]), [ '/sbin/logread' ]);
});

test('service: fixed command lines per action, nothing else', () => {
	let spawned = [];
	let c = ctx('empty', {}, [], spawned);

	service(c, 'restart');
	eq(spawned, [ [ RUNNER, 'mwan3', '/etc/init.d/mwan3', 'restart' ] ]);
	service(c, 'disable');
	eq(spawned[1], [ RUNNER, 'mwan3', '/etc/init.d/mwan3', 'disable' ]);
	eq(service(c, 'kill'), 2);
	eq(service(c, null), 2);
	eq(service(c, [ 'restart' ]), 2);
	eq(length(spawned), 2);
});

done();
