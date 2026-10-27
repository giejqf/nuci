// SPDX-License-Identifier: Apache-2.0
'use strict';

import { readfile } from 'fs';
import { test, eq, ok, here, done } from 'harness';
import { uci_stub, ubus_stub } from 'stubs';
import { data_dir, parse_fetch, parse_log, sources, series, status, service } from 'nuci.app.statistics';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-statistics/rpcd/test/fixtures';
// Recorded on the 25.12.0 armsr lab (collectd 5.12, rrdtool 1.0.50, Interval 5).
const SERVICE = json(readfile(fixtures + '/service-list.json'));
const LOGREAD = readfile(fixtures + '/logread.txt');
const RRD = '/usr/bin/rrdtool';

// rrdtool fetch answers recorded for `-r 5 -s -300`.
function fetch_stub(ran) {
	return (argv) => {
		push(ran ?? [], argv);

		if (argv[0] == '/sbin/logread')
			return LOGREAD;

		if (argv[0] != RRD || argv[1] != 'fetch')
			return null;

		let key = replace(replace(argv[2], '/tmp/rrd/OpenWrt/', ''), /\.rrd$/, '');

		return readfile(`${fixtures}/fetch/${replace(key, '/', '_')}.txt`);
	};
}

function ctx(root, data, ran, spawned) {
	return {
		root: fixtures + '/' + root,
		ubus: ubus_stub({ 'service.list': (root == 'root') ? SERVICE : {} }),
		uci: uci_stub({ collectd: { rrdtool: { '.type': 'plugin', DataDir: '/tmp/rrd' }, ...(data ?? {}) } }),
		run: fetch_stub(ran),
		spawn: (argv) => { push(spawned ?? [], argv); return 0; },
	};
}

test('data_dir: absolute paths without ".." or odd characters, nothing otherwise', () => {
	eq(data_dir(ctx('root')), '/tmp/rrd');
	eq(data_dir(ctx('root', { rrdtool: { DataDir: '/mnt/usb/rrd/' } })), '/mnt/usb/rrd');
	eq(data_dir(ctx('root', { rrdtool: { DataDir: '/tmp/../etc' } })), null);
	eq(data_dir(ctx('root', { rrdtool: { DataDir: 'tmp/rrd' } })), null);
	eq(data_dir(ctx('root', { rrdtool: { DataDir: '/tmp/rrd"\nLoadPlugin exec' } })), null);
	eq(data_dir(ctx('root', { rrdtool: {} })), null);
});

test('parse_fetch: header names, nan as null, exponent numbers', () => {
	let d = parse_fetch('timestamp    rx                tx\n\n1793061875:  nan  nan\n1793061880:  9.2160000000e+01  0.0000000000e+00\n');

	eq(d.ds, [ 'rx', 'tx' ]);
	eq(d.rows, [ [ 1793061875, [ null, null ] ], [ 1793061880, [ 92.16, 0.0 ] ] ]);
	// newer rrdtool versions print no "timestamp" word
	eq(parse_fetch('                  value\n\n10: 1.0e+00\n').ds, [ 'value' ]);
	eq(parse_fetch(''), null);
});

test('sources: instances and their data sets from the data directory', () => {
	let s = sources(ctx('root'));

	eq([ s.datadir, s.host, s.hosts ], [ '/tmp/rrd', 'OpenWrt', [ 'OpenWrt' ] ]);
	eq(map(s.sources, (x) => [ x.plugin, x.instance ]),
		[ [ 'cpu', '0' ], [ 'df', 'overlay' ], [ 'interface', 'br-lan' ], [ 'load', '' ], [ 'memory', '' ], [ 'ping', '' ] ]);
	eq(s.sources[3].files, [ 'load' ]);
	eq(s.sources[1].files, [ 'df_complex-free', 'df_complex-reserved', 'df_complex-used' ]);

	eq(sources(ctx('empty')), { datadir: '/tmp/rrd', host: null, hosts: [], sources: [] });
	eq(sources(ctx('root', { rrdtool: {} })), { datadir: null, host: null, hosts: [], sources: [] });
});

test('series: one shared time axis, trailing unknown row dropped, argv fixed', () => {
	let ran = [];
	let s = series(ctx('root', {}, ran), { plugin: 'interface', instance: 'br-lan', type: 'if_octets', since: 300, points: 60 });

	eq(ran, [ [ RRD, 'fetch', '/tmp/rrd/OpenWrt/interface-br-lan/if_octets.rrd', 'AVERAGE', '-r', '5', '-s', '-300' ] ]);
	eq([ s.host, s.plugin, s.instance, s.since, s.step ], [ 'OpenWrt', 'interface', 'br-lan', 300, 5 ]);
	eq(map(s.series, (x) => [ x.file, x.type, x.type_instance, x.ds ]),
		[ [ 'if_octets', 'if_octets', '', 'rx' ], [ 'if_octets', 'if_octets', '', 'tx' ] ]);
	ok(length(s.times) > 20 && length(s.times) <= 61, `times ${length(s.times)}`);
	eq(map(s.series, (x) => length(x.values)), [ length(s.times), length(s.times) ]);
	// the first and the last timestamp both carry data
	ok(s.series[0].values[0] != null && s.series[0].values[-1] != null);
	eq(s.times[1] - s.times[0], 5);
});

test('series: cpu states (eight files) and no type filter', () => {
	let ran = [];
	let s = series(ctx('root', {}, ran), { plugin: 'cpu', instance: '0', since: 300, points: 60 });

	eq(length(ran), 8);
	eq(sort(map(s.series, (x) => x.type_instance)), [ 'idle', 'interrupt', 'nice', 'softirq', 'steal', 'system', 'user', 'wait' ]);
	eq(s.series[0].ds, 'value');
});

test('series: load has three data sources in one file; empty instance name', () => {
	let s = series(ctx('root'), { plugin: 'load', since: 300, points: 60 });

	eq(map(s.series, (x) => x.ds), [ 'shortterm', 'midterm', 'longterm' ]);
	eq(s.instance, '');
});

test('series: points limits the rows by averaging', () => {
	let s = series(ctx('root'), { plugin: 'load', since: 300, points: 10 });

	ok(length(s.times) <= 10, `times ${length(s.times)}`);
	ok(s.step >= 10, `step ${s.step}`);
	eq(map(s.series, (x) => length(x.values)), [ length(s.times), length(s.times), length(s.times) ]);
});

test('series: the type filter keeps only that type (ping vs ping_droprate)', () => {
	let s = series(ctx('root'), { plugin: 'ping', type: 'ping', since: 300, points: 60 });

	eq(map(s.series, (x) => [ x.file, x.type_instance ]), [ [ 'ping-127.0.0.1', '127.0.0.1' ] ]);
	eq(series(ctx('root'), { plugin: 'ping', type: 'nothing', since: 300, points: 60 }), 4);
});

test('series: arguments are validated, names must exist on disk', () => {
	const bad = [
		{ plugin: '../etc' }, { plugin: 'cpu/../..' }, { plugin: '' }, { plugin: 'cpu', instance: '../..' },
		{ plugin: 'cpu', instance: '.hidden' }, { plugin: 'cpu', instance: '0', type: '../x' },
		{ plugin: 'cpu', instance: '0', since: 5 }, { plugin: 'cpu', instance: '0', since: 99999999 },
		{ plugin: 'cpu', instance: '0', points: 2 }, { plugin: 'cpu', instance: '0', points: 100000 },
	];
	let ran = [];

	for (let a in bad)
		eq(series(ctx('root', {}, ran), a), 2, sprintf('%J', a));

	eq(ran, []);
	// well-formed but absent
	eq(series(ctx('root', {}, ran), { plugin: 'cpu', instance: '7' }), 4);
	eq(series(ctx('root', {}, ran), { plugin: 'thermal', instance: '' }), 4);
	eq(series(ctx('empty', {}, ran), { plugin: 'cpu', instance: '0' }), 4);
	eq(series(ctx('root', { rrdtool: {} }, ran), { plugin: 'cpu', instance: '0' }), 4);
	eq(ran, []);
});

test('status: service, installed modules, data size, log', () => {
	let ran = [];
	let s = status(ctx('root', {}, ran));

	eq([ s.enabled, s.running, s.rrdtool, s.hostname, s.datadir, s.host ], [ true, true, true, 'OpenWrt', '/tmp/rrd', 'OpenWrt' ]);
	eq(s.installed, [ 'cpu', 'memory', 'load', 'interface', 'df', 'ping', 'rrdtool' ]);
	eq(s.files, 25);
	eq(s.bytes, 0);
	ok(length(s.log) > 0 && length(s.log) <= 15);
	ok(index(s.log[0], 'daemon.err') < 0, 'syslog prefix removed');
	eq(ran[0], [ '/sbin/logread', '-l', '100', '-e', 'collectd' ]);

	s = status(ctx('empty', { rrdtool: {} }));
	eq([ s.enabled, s.running, s.rrdtool, s.datadir, s.host, s.files, s.installed ], [ false, false, false, null, null, 0, [] ]);
});

test('parse_log: syslog prefix removed', () => {
	eq(parse_log('Tue Oct 27 00:44:30 2026 daemon.err collectd[5749]: Initialization complete, entering read-loop.\n'),
		[ 'Initialization complete, entering read-loop.' ]);
});

test('service: fixed command lines per action, nothing else', () => {
	let spawned = [];
	let c = ctx('empty', {}, [], spawned);

	service(c, 'restart');
	eq(spawned, [ [ RUNNER, 'collectd', '/etc/init.d/collectd', 'restart' ] ]);
	eq(service(c, 'kill'), 2);
	eq(service(c, ';reboot'), 2);
	eq(length(spawned), 1);
});

done();
