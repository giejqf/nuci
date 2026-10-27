// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-statistics: reads what collectd's rrdtool plugin stores (one RRD
// file per data set under <DataDir>/<host>/<plugin>[-<instance>]/<type>[-<type instance>].rrd),
// the state of the collectd service and its start/stop as a detached job.
//
// collectd itself is configured through its own uci config (/etc/config/collectd,
// turned into collectd.conf by /etc/init.d/collectd); the page edits that
// through the host's uci model. Nothing here writes configuration.
//
// Every directory and file name that reaches rrdtool comes out of a readdir
// of the data directory: the caller's strings are only compared with what
// exists, never concatenated into a path unchecked.

'use strict';

import { glob, lsdir, stat } from 'fs';
import { context, lines, read_trim } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'collectd';
const INIT = '/etc/init.d/collectd';
const RRDTOOL = '/usr/bin/rrdtool';
const PLUGIN_DIR = '/usr/lib/collectd';
// Plugins the page can configure, plus the ones it needs to exist.
const PLUGINS = [ 'cpu', 'memory', 'load', 'interface', 'df', 'ping', 'thermal' ];
const MODULES = [ ...PLUGINS, 'rrdtool' ];
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ '/bin/sh', '-c', `${INIT} enable && ${INIT} start` ],
	disable: [ '/bin/sh', '-c', `${INIT} stop; ${INIT} disable` ],
};

const MAX_SOURCES = 512;
const MAX_FILES = 32;
const MIN_SINCE = 60;
const MAX_SINCE = 31622400;
const DEFAULT_SINCE = 3600;
const MIN_POINTS = 10;
const MAX_POINTS = 720;
const DEFAULT_POINTS = 240;
const LOG_LINES = 15;

const PATH_RE = /^\/[A-Za-z0-9_.\/-]*$/;
const NAME_RE = /^[A-Za-z0-9_]{1,64}$/;
const TYPE_RE = /^[A-Za-z0-9_]{1,64}$/;
const NUM_RE = /^-?[0-9]+(\.[0-9]*)?([eE][-+]?[0-9]+)?$/;

// Directory the rrdtool plugin writes to; null when it is not (validly) set,
// in which case collectd would write relative to its BaseDir.
function data_dir(c) {
	let dir = c.uci?.get('collectd', 'rrdtool', 'DataDir');

	if (type(dir) != 'string' || !match(dir, PATH_RE) || index(dir, '..') >= 0)
		return null;

	return rtrim(dir, '/') || null;
}

// The host directory collectd uses: its Hostname option, else the system name.
function own_host(c) {
	let h = c.uci?.get('collectd', 'globals', 'Hostname');

	if (type(h) == 'string' && length(h))
		return h;

	return read_trim(c, '/proc/sys/kernel/hostname');
}

function safe_name(s) {
	return type(s) == 'string' && length(s) && index(s, '/') < 0 && index(s, '\u0000') < 0 &&
		substr(s, 0, 1) != '.';
}

function hosts(c, dir) {
	return filter(sort(lsdir(c.root + dir) ?? []), (h) => safe_name(h) && stat(`${c.root}${dir}/${h}`)?.type == 'directory');
}

// Host directory to read: the system's own when it exists, else the first.
function pick_host(c, dir, wanted) {
	let all = hosts(c, dir);

	if (wanted != null && index(all, wanted) >= 0)
		return wanted;

	let mine = own_host(c);

	if (mine != null && index(all, mine) >= 0)
		return mine;

	return all[0];
}

// "df-sys-firmware" -> { plugin: "df", instance: "sys-firmware" }
function split_dir(name) {
	let i = index(name, '-');

	return (i < 0) ? { plugin: name, instance: '' } : { plugin: substr(name, 0, i), instance: substr(name, i + 1) };
}

// "cpu-idle.rrd" -> { type: "cpu", type_instance: "idle" }
function split_file(file) {
	let name = substr(file, 0, length(file) - 4);
	let i = index(name, '-');

	return (i < 0) ? { file: name, type: name, type_instance: '' }
		: { file: name, type: substr(name, 0, i), type_instance: substr(name, i + 1) };
}

function rrd_files(c, path) {
	return filter(sort(lsdir(c.root + path) ?? []), (f) => safe_name(f) && match(f, /\.rrd$/) != null);
}

// Which data sets exist: [{ plugin, instance, files: ["cpu-idle", ...] }]
function sources(ctx) {
	let c = context(ctx);
	let dir = data_dir(c);

	if (dir == null)
		return { datadir: null, host: null, hosts: [], sources: [] };

	let host = pick_host(c, dir);

	if (host == null)
		return { datadir: dir, host: null, hosts: [], sources: [] };

	let out = [];

	for (let d in sort(lsdir(`${c.root}${dir}/${host}`) ?? [])) {
		if (length(out) >= MAX_SOURCES)
			break;

		if (!safe_name(d) || stat(`${c.root}${dir}/${host}/${d}`)?.type != 'directory')
			continue;

		let s = split_dir(d);

		s.files = map(rrd_files(c, `${dir}/${host}/${d}`), (f) => substr(f, 0, length(f) - 4));
		push(out, s);
	}

	return { datadir: dir, host, hosts: hosts(c, dir), sources: out };
}

// rrdtool fetch output ("timestamp ds1 ds2" header, then "<ts>: v1 v2" rows;
// "nan" for unknown) -> { ds: [...], rows: [[ts, [v...]]] }
function parse_fetch(text) {
	let ds = null, rows = [];

	for (let l in lines(text)) {
		let m = match(l, /^([0-9]+):\s+(.*)$/);

		if (!m) {
			if (ds == null) {
				let words = split(trim(l), /\s+/);

				if (words[0] == 'timestamp')
					shift(words);

				ds = words;
			}

			continue;
		}

		push(rows, [ +m[1], map(split(trim(m[2]), /\s+/), (v) => match(v, NUM_RE) ? +v : null) ]);
	}

	return (ds == null) ? null : { ds, rows };
}

// Average the non-null values of every `k` consecutive rows.
function downsample(times, columns, k) {
	let t = [], cols = map(columns, () => []);

	for (let i = 0; i < length(times); i += k) {
		push(t, times[i]);

		for (let j = 0; j < length(columns); j++) {
			let sum = 0, n = 0;

			for (let r = i; r < i + k && r < length(times); r++)
				if (columns[j].values[r] != null) {
					sum += columns[j].values[r];
					n++;
				}

			push(cols[j], n ? sum / n : null);
		}
	}

	return { times: t, values: cols };
}

// The values of one plugin instance over the last `since` seconds, at most
// `points` per series, all on one shared time axis.
// args: { plugin, instance, type?, since?, points?, host? }
function series(ctx, args) {
	let c = context(ctx);
	let plugin = args.plugin, instance = args.instance ?? '';
	let since = args.since ?? DEFAULT_SINCE, points = args.points ?? DEFAULT_POINTS;

	if (type(plugin) != 'string' || !match(plugin, NAME_RE) || type(instance) != 'string' ||
	    !(instance == '' || safe_name(instance)) ||
	    (args.type != null && (type(args.type) != 'string' || !match(args.type, TYPE_RE))) ||
	    type(since) != 'int' || since < MIN_SINCE || since > MAX_SINCE ||
	    type(points) != 'int' || points < MIN_POINTS || points > MAX_POINTS)
		return STATUS.INVALID_ARGUMENT;

	let dir = data_dir(c);

	if (dir == null)
		return STATUS.NOT_FOUND;

	let host = pick_host(c, dir, args.host);

	if (host == null)
		return STATUS.NOT_FOUND;

	// The instance directory has to exist as listed on disk.
	let dname = (instance == '') ? plugin : `${plugin}-${instance}`;

	if (index(lsdir(`${c.root}${dir}/${host}`) ?? [], dname) < 0)
		return STATUS.NOT_FOUND;

	let base = `${dir}/${host}/${dname}`;
	let found = [];

	for (let f in rrd_files(c, base)) {
		let s = split_file(f);

		if (args.type == null || s.type == args.type)
			push(found, s);

		if (length(found) >= MAX_FILES)
			break;
	}

	if (!length(found))
		return STATUS.NOT_FOUND;

	let res = int((since + points - 1) / points);
	let ts = {}, cols = [];

	for (let s in found) {
		let out = c.run([ RRDTOOL, 'fetch', `${base}/${s.file}.rrd`, 'AVERAGE', '-r', `${res}`, '-s', `-${since}` ]);
		let doc = parse_fetch(out);

		if (doc == null)
			continue;

		for (let j = 0; j < length(doc.ds); j++) {
			let values = {};

			for (let row in doc.rows) {
				ts[row[0]] = true;
				values[row[0]] = row[1][j];
			}

			push(cols, { file: s.file, type: s.type, type_instance: s.type_instance, ds: doc.ds[j], map: values });
		}
	}

	let times = sort(map(keys(ts), (k) => +k));

	// Rows nobody has a value for (RRD not filled yet, the row still open).
	let first = null, last = null;

	for (let i = 0; i < length(times); i++)
		for (let col in cols)
			if (col.map[times[i]] != null) {
				first ??= i;
				last = i;
				break;
			}

	let columns = [];

	if (first != null) {
		times = slice(times, first, last + 1);

		for (let col in cols)
			push(columns, { ...col, values: map(times, (tm) => col.map[tm]) });
	}
	else {
		times = [];
	}

	let step = (length(times) > 1) ? times[1] - times[0] : res;

	if (length(times) > points * 5 / 4) {
		let k = int((length(times) + points - 1) / points);
		let d = downsample(times, columns, k);

		times = d.times;
		step *= k;

		for (let j = 0; j < length(columns); j++)
			columns[j].values = d.values[j];
	}

	return {
		host, plugin, instance, since, step, times,
		series: map(columns, (col) => ({
			file: col.file, type: col.type, type_instance: col.type_instance, ds: col.ds, values: col.values,
		})),
	};
}

function dir_size(c, path) {
	let bytes = 0, files = 0;

	for (let d in lsdir(c.root + path) ?? []) {
		if (!safe_name(d))
			continue;

		for (let f in rrd_files(c, `${path}/${d}`)) {
			bytes += stat(`${c.root}${path}/${d}/${f}`)?.size ?? 0;
			files++;
		}
	}

	return { bytes, files };
}

// collectd's lines from the system log, without the syslog prefix.
function parse_log(text) {
	let out = [];

	for (let l in lines(text)) {
		let i = index(l, ']: ');

		push(out, (i < 0) ? trim(l) : trim(substr(l, i + 3)));
	}

	return slice(out, -LOG_LINES);
}

function status(ctx) {
	let c = context(ctx);

	let svc = c.ubus?.call('service', 'list', { name: NAME })?.[NAME];
	let running = false;

	for (let n, inst in svc?.instances ?? {})
		if (inst.running)
			running = true;

	let dir = data_dir(c);
	let host = (dir != null) ? pick_host(c, dir) : null;

	return {
		enabled: length(glob(`${c.root}/etc/rc.d/S*${NAME}`) ?? []) > 0,
		running,
		rrdtool: stat(c.root + RRDTOOL) != null,
		installed: filter(MODULES, (m) => stat(`${c.root}${PLUGIN_DIR}/${m}.so`) != null),
		hostname: own_host(c),
		datadir: dir,
		host,
		...((host != null) ? dir_size(c, `${dir}/${host}`) : { bytes: 0, files: 0 }),
		log: parse_log(c.run([ '/sbin/logread', '-l', '100', '-e', NAME ])),
		job: job_status(c, NAME),
	};
}

function service(ctx, action) {
	ctx = context(ctx);

	let argv = ACTIONS[action];

	if (type(action) != 'string' || !argv)
		return STATUS.INVALID_ARGUMENT;

	return start(ctx, NAME, argv);
}

export { data_dir, parse_fetch, parse_log, sources, series, status, service };
