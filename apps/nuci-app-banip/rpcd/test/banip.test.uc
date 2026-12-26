// SPDX-License-Identifier: Apache-2.0
'use strict';

import { readfile, writefile, mkdir } from 'fs';
import { test, eq, here, done } from 'harness';
import {
	valid_ip4, valid_ip6, valid_net, valid_mac, valid_domain, valid_line,
	status, feeds, countries, lists, run, set_list, report, log, search, content
} from 'nuci.app.banip';

const fixtures = here() + '/../../apps/nuci-app-banip/rpcd/test/fixtures';
const RUNNER = '/usr/libexec/nuci/run-job';
const INIT = '/etc/init.d/banip';

function ctx(root, spawned, outputs) {
	return {
		root: root ?? fixtures + '/root',
		spawn: (argv) => { push(spawned ?? [], argv); return 0; },
		run: (argv) => outputs?.[join(' ', argv)],
	};
}

test('status: runtime JSON of banIP 1.9.1 (recorded on 25.12.0)', () => {
	let s = status(ctx());

	eq(s.state, 'active');
	eq(s.version, '1.9.1-r2');
	eq([ s.elements, s.chains, s.sets, s.rules ], [ 6, 7, 8, 35 ]);
	eq(length(s.active_sets), 8);
	eq(s.active_sets[2], 'allowlist.v4');
	eq(s.wan_devices, [ 'eth1' ]);
	eq(s.wan_interfaces, [ 'wan', 'wan6' ]);
	eq(s.trigger_interfaces, []);
	eq(s.uplink, [ '10.0.2.15/24', 'fec0::5054:ff:fe12:3457/64' ]);
	eq(s.last_run, { mode: 'reload', time: '2026-10-27 00:49:04', duration: 1 });
	eq(s.autostart, true);
	eq(s.job, { name: 'banip', running: false });
});

test('status before banIP ever ran', () => {
	let s = status(ctx(fixtures + '/empty'));

	eq([ s.state, s.elements, s.active_sets, s.last_run, s.autostart ], [ null, null, [], null, false ]);
});

test('status: the app\'s own nuci-banip service does not count as banIP\'s boot flag', () => {
	let root = '/tmp/nuci-banip-boot';

	system([ 'rm', '-rf', root ]);
	system([ 'mkdir', '-p', root + '/etc/rc.d' ]);
	writefile(root + '/etc/rc.d/S99nuci-banip', '');
	eq(status(ctx(root)).autostart, false);
	writefile(root + '/etc/rc.d/S95banip', '');
	eq(status(ctx(root)).autostart, true);
	system([ 'rm', '-rf', root ]);
});

test('status: busy only while the lock directory exists and its process is alive', () => {
	let root = '/tmp/nuci-banip-busy';

	system([ 'rm', '-rf', root ]);
	system([ 'mkdir', '-p', root + '/var/run/banIP', root + '/proc/4242' ]);
	writefile(root + '/var/run/banIP/banIP.pid', '4242\n');
	writefile(root + '/proc/4242/stat', '4242 (sh) S');

	eq(status(ctx(root)).busy, false); // no lock

	system([ 'mkdir', root + '/var/run/banIP/banIP.lock' ]);
	eq(status(ctx(root)).busy, true);

	system([ 'rm', '-rf', root + '/proc/4242' ]);
	eq(status(ctx(root)).busy, false); // stale lock

	system([ 'rm', '-rf', root ]);
	eq(status(ctx()).busy, false);
});

test('feeds: the stock catalogue with directions and protocols', () => {
	let f = feeds(ctx());

	eq(f.custom, false);
	eq(length(f.feeds), 40);
	eq(f.feeds[0].name, 'asn');
	let doh = filter(f.feeds, e => e.name == 'doh')[0];
	eq(doh, { name: 'doh', descr: 'public DoH-Server', chain: 'out', ipv4: true, ipv6: true, host: 'raw.githubusercontent.com' });
	let bs = filter(f.feeds, e => e.name == 'backscatterer')[0];
	eq([ bs.chain, bs.ipv4, bs.ipv6 ], [ 'in', true, false ]);
});

test('countries: code, registry and name', () => {
	let c = countries(ctx());

	eq(c.regions, [ 'AFRINIC', 'APNIC', 'ARIN', 'LACNIC', 'RIPE' ]);
	eq(length(c.countries), 242);
	eq(filter(c.countries, e => e.code == 'ae')[0], { code: 'ae', rir: 'RIPE', name: 'United Arab Emirates' });
});

test('lists: raw lines with comments', () => {
	let l = lists(ctx());

	eq(l.allow, [ '10.0.2.0/24            # uplink added on 2026-10-27 00:44:22' ]);
	eq(l.block, [
		'203.0.113.7', '198.51.100.0/24 # test net', '# a comment', '', '2001:db8::/32',
		'aa:bb:cc:dd:ee:ff 192.0.2.9 # laptop', 'bad.example.org'
	]);
	eq(l.limited, { allow: false, block: false });
});

test('addresses, networks, MACs and domains are validated', () => {
	for (let a in [ '1.2.3.4', '0.0.0.0', '255.255.255.255' ])
		eq(valid_ip4(a), true, a);

	for (let a in [ '', '1.2.3', '1.2.3.256', '01.2.3.4', '1.2.3.4.5', 'a.b.c.d', '1.2.3.-4' ])
		eq(valid_ip4(a), false, a);

	for (let a in [ '::', '::1', '2001:db8::', '2001:db8::1', 'fe80::1:2:3:4', '1:2:3:4:5:6:7:8', '1::8' ])
		eq(valid_ip6(a), true, a);

	for (let a in [ '', ':', ':::', '1:2:3:4:5:6:7', '1:2:3:4:5:6:7:8:9', '1::2::3', 'g::1', '12345::1', '1:2:3:4:5:6:7:8:', ':1:2:3:4:5:6:7', '::ffff:1.2.3.4' ])
		eq(valid_ip6(a), false, a);

	for (let n in [ '10.0.0.0/8', '1.2.3.4/32', '2001:db8::/32', '::/0', '1.2.3.4' ])
		eq(valid_net(n), true, n);

	for (let n in [ '1.2.3.4/33', '::/129', '1.2.3.4/', '1.2.3.4/1/2', '/8', '1.2.3.4/-1' ])
		eq(valid_net(n), false, n);

	eq(valid_mac('aa:bb:cc:dd:ee:ff'), true);
	eq(valid_mac('AA:BB:CC:DD:EE:FF/48'), true);
	eq(valid_mac('aa:bb:cc:dd:ee'), false);
	eq(valid_mac('aa:bb:cc:dd:ee:ff/49'), false);

	for (let d in [ 'example.com', 'ads.nuci-e2e.test', 'a_b.example.org' ])
		eq(valid_domain(d), true, d);

	for (let d in [ 'localhost', 'Example.com', '-a.example', 'a..b', 'a.b1', 'a;reboot.com', '$(id).com' ])
		eq(valid_domain(d), false, d);
});

test('list lines: entries with comments pass, anything else fails', () => {
	for (let l in [
		'', '   ', '# comment', '  # indented comment', '203.0.113.7', '203.0.113.7   # why', '10.0.0.0/8',
		'2001:db8::/32 # v6', 'aa:bb:cc:dd:ee:ff', 'aa:bb:cc:dd:ee:ff 192.0.2.9', 'aa:bb:cc:dd:ee:ff 2001:db8::1 # x',
		'aa:bb:cc:dd:ee:ff # only a comment', 'bad.example.org', "# it's $(fine); `really`"
	])
		eq(valid_line(l), true, l);

	for (let l in [
		'203.0.113.7 extra', '203.0.113.256', 'not-an-address', '203.0.113.7;reboot', '$(id)', 'aa:bb:cc:dd:ee:ff bad',
		'aa:bb:cc:dd:ee:ff 1.2.3.4 x', "203.0.113.7\x01", "203.0.113.7\r", 'a b', 123, null
	])
		eq(valid_line(l), false, sprintf('%J', l));

	eq(valid_line(sprintf('# %0300d', 0)), false); // longer than a line may be
});

function tmproot(state) {
	let root = '/tmp/nuci-banip-test';

	system([ 'rm', '-rf', root ]);
	mkdir(root);
	mkdir(root + '/etc');
	mkdir(root + '/etc/banip');
	mkdir(root + '/var');
	mkdir(root + '/var/run');
	mkdir(root + '/var/run/banIP');
	writefile(root + '/etc/banip/banip.blocklist', '198.51.100.9\n');
	writefile(root + '/var/run/banIP/banIP.runtime.json', `{ "status": "${state}" }`);

	return root;
}

test('set_list writes the file and reloads an active banIP; bad input changes nothing', () => {
	let root = tmproot('active');
	let spawned = [];

	let r = set_list(ctx(root, spawned), 'block', [ '203.0.113.7', '# note', '', '198.51.100.0/24 # test net  ', '' ]);
	eq(r.reloaded, true);
	eq(r.job != null, true);
	eq(readfile(root + '/etc/banip/banip.blocklist'), '203.0.113.7\n# note\n\n198.51.100.0/24 # test net\n');
	eq(spawned, [ [ RUNNER, 'banip', INIT, 'reload' ] ]);

	eq(set_list(ctx(root), 'block', [ '203.0.113.8', 'bad;rm -rf /' ]), 2);
	eq(set_list(ctx(root), 'shadow', [ '203.0.113.8' ]), 2);
	eq(set_list(ctx(root), 'block', '203.0.113.8'), 2);
	eq(set_list(ctx(root), 'block', [ 5 ]), 2);
	eq(readfile(root + '/etc/banip/banip.blocklist'), '203.0.113.7\n# note\n\n198.51.100.0/24 # test net\n');

	r = set_list(ctx(root), 'allow', []);
	eq(r.reloaded, true);
	eq(readfile(root + '/etc/banip/banip.allowlist'), '');
	system([ 'rm', '-rf', root ]);
});

test('set_list does not reload a banIP that is not active', () => {
	for (let state in [ 'disabled', 'stopped', 'processing', 'error' ]) {
		let root = tmproot(state);
		let spawned = [];

		eq(set_list(ctx(root, spawned), 'block', [ '203.0.113.7' ]), { job: null, reloaded: false }, state);
		eq(readfile(root + '/etc/banip/banip.blocklist'), '203.0.113.7\n');
		eq(spawned, []);
		system([ 'rm', '-rf', root ]);
	}
});

test('set_list while banIP is busy saves the file and leaves the reload to banIP', () => {
	let root = tmproot('active');
	let spawned = [];

	system([ 'mkdir', '-p', root + '/var/run/banIP/banIP.lock', root + '/proc/4242' ]);
	writefile(root + '/var/run/banIP/banIP.pid', '4242\n');
	writefile(root + '/proc/4242/stat', '4242 (sh) S');

	eq(set_list(ctx(root, spawned), 'block', [ '203.0.113.9' ]), { job: null, reloaded: true });
	eq(readfile(root + '/etc/banip/banip.blocklist'), '203.0.113.9\n');
	eq(spawned, []);
	system([ 'rm', '-rf', root ]);
});

test('set_list refuses oversized lists', () => {
	let root = tmproot('active');
	let many = [];

	for (let i = 0; i < 3001; i++)
		push(many, '203.0.113.7');

	eq(set_list(ctx(root), 'block', many), 2);

	let long = [];

	for (let i = 0; i < 300; i++)
		push(long, sprintf('# %0200d', i));

	eq(set_list(ctx(root), 'block', long), 2); // 60 KB
	eq(readfile(root + '/etc/banip/banip.blocklist'), '198.51.100.9\n');
	system([ 'rm', '-rf', root ]);
});

test('lists cuts a file that is too big to edit and says so', () => {
	let root = tmproot('active');
	let rows = [];

	for (let i = 0; i < 3500; i++)
		push(rows, `10.${i % 250}.${i % 7}.1`);

	writefile(root + '/etc/banip/banip.blocklist', join('\n', rows) + '\n');

	let l = lists(ctx(root));
	eq(l.limited, { allow: false, block: true });
	eq(length(l.block), 200);
	system([ 'rm', '-rf', root ]);
});

test('report: per-set figures of "report gen"', () => {
	let r = report(ctx());

	eq(r.available, true);
	eq(length(r.sets), 8);
	eq(filter(r.sets, s => s.name == 'allowlist.v4MAC')[0], { name: 'allowlist.v4MAC', elements: 0, inbound: false, outbound: true, in_hits: null, out_hits: 0, port: null });
	eq(filter(r.sets, s => s.name == 'blocklist.v4')[0], {
		name: 'blocklist.v4', elements: 2, inbound: true, outbound: true, in_hits: 0, out_hits: 0, port: null
	});
	eq(r.totals.sets, 8);
	eq(r.totals.elements, 6);
	eq(r.autoadd_allow, 2);

	eq(report(ctx(fixtures + '/empty')), { available: false, sets: [] });
});

test('log: banIP messages from logread', () => {
	let text = readfile(fixtures + '/logread.txt');
	let l = log(ctx(null, null, { '/sbin/logread -l 200 -e banIP': text }));

	eq(length(l.lines) > 5, true);
	eq(l.lines[0], { time: 'Oct 27 00:42:34 2026', level: 'err', text: 'banIP is disabled' });
	eq(l.lines[1], { time: 'Oct 27 00:44:22 2026', level: 'info', text: 'start banIP processing (reload, 1.9.1-r2)' });
	eq(log(ctx(null, null, {})), { lines: [] });
});

test('run, search and content start jobs with fixed argv', () => {
	let spawned = [];

	eq(type(run(ctx(null, spawned), 'restart')), 'object');
	eq(type(run(ctx(null, spawned), 'report')), 'object');
	eq(run(ctx(null, spawned), 'stop; reboot'), 2);
	eq(run(ctx(null, spawned), 'stop\n'), 2);
	let boot = [];
	run(ctx(null, boot), 'disable');
	eq(boot, [ [ RUNNER, 'banip', INIT, 'disable' ] ]);
	eq(run(ctx(null, spawned), 'search'), 2);
	eq(type(search(ctx(null, spawned), '203.0.113.7')), 'object');
	eq(type(search(ctx(null, spawned), '2001:db8::/32')), 'object');
	eq(search(ctx(null, spawned), '-x'), 2);
	eq(search(ctx(null, spawned), '1.2.3.4; id'), 2);
	eq(search(ctx(null, spawned), 'example.com'), 2);
	eq(type(content(ctx(null, spawned), 'blocklist.v4', false)), 'object');
	eq(type(content(ctx(null, spawned), 'country.de.v4', true)), 'object');
	eq(content(ctx(null, spawned), '-h', false), 2);
	eq(content(ctx(null, spawned), 'a b', false), 2);
	eq(content(ctx(null, spawned), '', false), 2);
	eq(spawned, [
		[ RUNNER, 'banip', INIT, 'restart' ],
		[ RUNNER, 'banip-report', INIT, 'report', 'gen' ],
		[ RUNNER, 'banip-search', INIT, 'search', '203.0.113.7' ],
		[ RUNNER, 'banip-search', INIT, 'search', '2001:db8::/32' ],
		[ RUNNER, 'banip-search', INIT, 'content', 'blocklist.v4', 'false' ],
		[ RUNNER, 'banip-search', INIT, 'content', 'country.de.v4', 'true' ],
	]);
});

test('text after a line break is refused everywhere', () => {
	let spawned = [];
	let c = ctx(null, spawned);

	eq(valid_net('192.0.2.1\n10.0.0.1'), false);
	eq(valid_net('192.0.2.0/24\n1'), false);
	eq(valid_ip6('::1\n'), false);
	eq(valid_mac('aa:bb:cc:dd:ee:ff\nx'), false);
	eq(valid_domain('example.org\nx'), false);
	eq(valid_line('192.0.2.1\n10.0.0.1'), false);
	eq(search(c, '192.0.2.1\n10.0.0.1'), 2);
	eq(content(c, 'blocklist.v4\nx', false), 2);
	eq(spawned, []);
});

done();
