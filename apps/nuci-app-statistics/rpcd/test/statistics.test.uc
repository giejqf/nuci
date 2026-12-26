// SPDX-License-Identifier: Apache-2.0
'use strict';

import { readfile } from 'fs';
import { test, eq, ok, here, done } from 'harness';
import { uci_stub, ubus_stub } from 'stubs';
import { data_dir, parse_header, parse_log, parse_xport, sources, series, status, service } from 'nuci.app.statistics';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-statistics/rpcd/test/fixtures';
// Recorded on the 25.12.0 armsr lab (collectd 5.12, rrdtool 1.0.50, Interval 5).
const SERVICE = json(readfile(fixtures + '/service-list.json'));
const LOGREAD = readfile(fixtures + '/logread.txt');
const RRD = '/usr/bin/rrdtool';

// The part of `<dir>/<file>.rrd` below the host directory.
const below = (path) => replace(replace(path, '/tmp/rrd/OpenWrt/', ''), /\.rrd$/s, '');

// `rrdtool fetch` answers for the header, `rrdtool xport` ones for the values
// (made from the same data; 25.12.7, rrdtool 1.0.50).
function rrd_stub(ran) {
	return (argv) => {
		push(ran ?? [], argv);

		if (argv[0] == '/sbin/logread')
			return LOGREAD;

		if (argv[0] == RRD && argv[1] == 'fetch')
			return readfile(`${fixtures}/fetch/${replace(below(argv[2]), '/', '_')}.txt`);

		if (argv[0] == RRD && argv[1] == 'xport')
			return readfile(`${fixtures}/xport/${split(below(substr(argv[6], length('DEF:d0='))), '/')[0]}-${argv[5]}.txt`);

		return null;
	};
}

function ctx(root, data, ran, spawned) {
	return {
		root: fixtures + '/' + root,
		ubus: ubus_stub({ 'service.list': (root == 'root') ? SERVICE : {} }),
		uci: uci_stub({ collectd: { rrdtool: { '.type': 'plugin', DataDir: '/tmp/rrd' }, ...(data ?? {}) } }),
		run: rrd_stub(ran),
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

test('parse_header: data source names, with and without the word "timestamp"', () => {
	eq(parse_header('timestamp    rx                tx\n\n1793061875:  nan  nan\n'), [ 'rx', 'tx' ]);
	eq(parse_header('                  value\n\n10: 1.0e+00\n'), [ 'value' ]);
	eq(parse_header('\n10: 1.0e+00\n'), []);
	eq(parse_header(null), []);
});

test('parse_xport: step, exponent numbers, NaN and infinity as null', () => {
	let row = (t, ...v) => `    <row><t>${t}</t>${join('', map(v, (x) => `<v>${x}</v>`))}</row>\n`;

	eq(parse_xport('  <step>300</step>\n' + row(300, '9.2160000000e+01', '0.0000000000e+00') + row(600, 'NaN', '-2e-1') + row(900, 'inf', '-inf')),
		{ step: 300, rows: [ [ 300, 92.16, 0.0 ], [ 600, null, -0.2 ], [ 900, null, null ] ] });
	eq(parse_xport(null), { step: 0, rows: [] });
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

	eq(ran, [
		[ RRD, 'fetch', '/tmp/rrd/OpenWrt/interface-br-lan/if_octets.rrd', 'AVERAGE', '-s', '-1' ],
		[ RRD, 'xport', '-s', '-300', '-m', '60',
			'DEF:d0=/tmp/rrd/OpenWrt/interface-br-lan/if_octets.rrd:rx:AVERAGE', 'XPORT:d0',
			'DEF:d1=/tmp/rrd/OpenWrt/interface-br-lan/if_octets.rrd:tx:AVERAGE', 'XPORT:d1' ],
	]);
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

	// eight headers, then one call for all values
	eq(length(ran), 9);
	eq(sort(map(s.series, (x) => x.type_instance)), [ 'idle', 'interrupt', 'nice', 'softirq', 'steal', 'system', 'user', 'wait' ]);
	eq(s.series[0].ds, 'value');
});

test('series: load has three data sources in one file; empty instance name', () => {
	let s = series(ctx('root'), { plugin: 'load', since: 300, points: 60 });

	eq(map(s.series, (x) => x.ds), [ 'shortterm', 'midterm', 'longterm' ]);
	eq(s.instance, '');
});

test('series: rrdtool averages down to the points asked for', () => {
	let s = series(ctx('root'), { plugin: 'load', since: 300, points: 10 });

	ok(length(s.times) <= 10, `times ${length(s.times)}`);
	eq(s.step, 30);
	// 1793062020 is a stray sample, 1793062050 unknown
	eq([ s.times[0], s.series[0].values[0] ], [ 1793062080, 0.048404947917 ]);
	eq(map(s.series, (x) => length(x.values)), [ length(s.times), length(s.times), length(s.times) ]);
});

test('series: the type filter keeps only that type (ping vs ping_droprate)', () => {
	let s = series(ctx('root'), { plugin: 'ping', type: 'ping', since: 300, points: 60 });

	eq(map(s.series, (x) => [ x.file, x.type_instance ]), [ [ 'ping-127.0.0.1', '127.0.0.1' ] ]);
	eq(series(ctx('root'), { plugin: 'ping', type: 'nothing', since: 300, points: 60 }), 4);
});

test('series: arguments are validated, names must exist on disk', () => {
	const bad = [
		{ plugin: '../etc' }, { plugin: 'cpu/../..' }, { plugin: '' }, { plugin: 'cpu', instance: '../..' }, { plugin: "cpu\nx" },
		{ plugin: 'cpu', instance: '0', type: "cpu\n../x" },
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
	ok(length(s.log) > 0 && length(s.log) <= 50);
	ok(index(s.log[0], 'daemon.err') < 0, 'syslog prefix removed');
	eq(ran[0], [ '/sbin/logread', '-l', '100', '-e', 'collectd' ]);

	s = status(ctx('empty', { rrdtool: {} }));
	eq([ s.enabled, s.running, s.rrdtool, s.datadir, s.host, s.files, s.installed ], [ false, false, false, null, null, 0, [] ]);
});

test('status: a hand-written configuration is reported only when it exists', () => {
	eq(status(ctx('root')).custom_config, null);
	eq(status(ctx('root', { globals: { alt_config_file: '/usr/bin/rrdtool' } })).custom_config, '/usr/bin/rrdtool');
	eq(status(ctx('root', { globals: { alt_config_file: '/etc/none.conf' } })).custom_config, null);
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
	service(c, 'enable');
	eq(spawned[1], [ RUNNER, 'collectd', '/etc/init.d/collectd', 'enable' ]);
	eq(service(c, 'kill'), 2);
	eq(service(c, "stop\nstart"), 2);
	eq(service(c, ';reboot'), 2);
	eq(length(spawned), 2);
});

done();
