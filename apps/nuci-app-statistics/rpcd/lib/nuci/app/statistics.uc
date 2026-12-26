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
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ],
};

const MAX_SOURCES = 512;
const MAX_FILES = 32;
const MIN_SINCE = 60;
const MAX_SINCE = 31622400;
const DEFAULT_SINCE = 3600;
const MIN_POINTS = 10;
const MAX_POINTS = 720;
const DEFAULT_POINTS = 240;
const LOG_LINES = 50;

const PATH_RE = /^\/[A-Za-z0-9_.\/-]*$/s;
const NAME_RE = /^[A-Za-z0-9_]{1,64}$/s;
const TYPE_RE = /^[A-Za-z0-9_]{1,64}$/s;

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
	return filter(sort(lsdir(c.root + path) ?? []), (f) => safe_name(f) && match(f, /\.rrd$/s) != null);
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

// The data sources of a file: the header of `rrdtool fetch` ("timestamp ds1 ds2").
function parse_header(text) {
	for (let l in lines(text)) {
		if (index(l, ':') >= 0)
			break;

		let ds = filter(split(trim(l), ' '), (w) => length(w) && w != 'timestamp');

		if (length(ds))
			return ds;
	}

	return [];
}

// The rows of `rrdtool xport` ("<row><t>ts</t><v>v1</v>...</row>", "NaN" for
// unknown) and its step -> { step, rows: [[ts, v...]] }.
function parse_xport(text) {
	let step = 0, rows = [];

	for (let l in split(text ?? '', '\n')) {
		let row = [];

		for (let part in split(l, '<')) {
			let value = +substr(part, index(part, '>') + 1);

			if (substr(part, 0, 5) == 'step>')
				step = value;
			else if (substr(part, 0, 2) == 't>')
				push(row, value);
			else if (substr(part, 0, 2) == 'v>')
				// NaN and infinity have no difference to themselves
				push(row, (value - value == 0) ? value : null);
		}

		if (length(row) > 1)
			push(rows, row);
	}

	return { step, rows };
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

	// rrdtool averages and puts all files on one axis itself: rpcd answers
	// nobody else meanwhile, and a month can be thousands of stored rows.
	let argv = [ RRDTOOL, 'xport', '-s', `-${since}`, '-m', `${points}` ], cols = [];

	for (let s in found) {
		let file = `${base}/${s.file}.rrd`;

		for (let ds in parse_header(c.run([ RRDTOOL, 'fetch', file, 'AVERAGE', '-s', '-1' ]))) {
			let id = `d${length(cols)}`;

			push(argv, `DEF:${id}=${replace(file, /[\\:]/gs, '\\$&')}:${ds}:AVERAGE`, `XPORT:${id}`);
			push(cols, { file: s.file, type: s.type, type_instance: s.type_instance, ds });
		}
	}

	let doc = length(cols) ? parse_xport(c.run(argv)) : { step: 0, rows: [] };
	let rows = doc.rows, known = (row) => length(filter(row, (v) => v != null)) > 1;

	// Where rrdtool 1.0.50 averages, its first row holds a stray single sample.
	shift(rows);

	// From the first to the last row with a value.
	while (length(rows) && !known(rows[0]))
		shift(rows);

	while (length(rows) && !known(rows[-1]))
		pop(rows);

	return {
		host, plugin, instance, since, step: doc.step, times: map(rows, (row) => row[0]),
		series: map(cols, (col, i) => ({ ...col, values: map(rows, (row) => row[i + 1]) })),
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

// The init script links this file in place of the generated configuration.
function custom_config(c) {
	let path = c.uci?.get('collectd', 'globals', 'alt_config_file');

	return (type(path) == 'string' && length(path) && stat(c.root + path)) ? path : null;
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
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${NAME}`) ?? []) > 0,
		running,
		rrdtool: stat(c.root + RRDTOOL) != null,
		installed: filter(MODULES, (m) => stat(`${c.root}${PLUGIN_DIR}/${m}.so`) != null),
		hostname: own_host(c),
		custom_config: custom_config(c),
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

export { data_dir, parse_header, parse_log, parse_xport, sources, series, status, service };
