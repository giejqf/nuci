// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, readfile, realpath, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/vnstat';
const DAEMON = '/usr/sbin/vnstatd';
const CLI = '/usr/bin/vnstat';
const VNSTATI = '/usr/bin/vnstati';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const CONF = '/etc/vnstat.conf';
const DATABASE_DIR = '/var/lib/vnstat';
// The list's name in vnstat's JSON → its letter and the most entries to return.
const PERIODS = {
	fiveminute: [ 'f', 72 ],
	hour: [ 'h', 48 ],
	day: [ 'd', 62 ],
	month: [ 'm', 24 ],
	year: [ 'y', 20 ],
	top: [ 't', 20 ],
};
// The five-minute graph draws one pixel per entry and takes no fewer than a day.
const GRAPHS = {
	s: [ '-s' ],
	'5': [ '-5g', '288', '250' ],
	h: [ '-hg' ],
	d: [ '-d' ],
	m: [ '-m' ],
	y: [ '-y' ],
	t: [ '-t' ],
};

function valid_iface(name) {
	// Not a leading dash: vnstat would read an option.
	return type(name) == 'string' && length(name) <= 32 && !!match(name, /^[a-zA-Z0-9._:@][a-zA-Z0-9._:@-]*$/s);
}

function parse_json(text) {
	try {
		return type(text) == 'string' ? json(text) : null;
	}
	catch (e) {
		return null;
	}
}

// Whether the recorded traffic is gone after a reboot (/var is a RAM disk).
function volatile_database(c) {
	let m = match(readfile(`${c.root}${CONF}`) ?? '', /(^|\n)DatabaseDir[ \t]+"?([^"\n]+)"?/s);
	let dir = m ? rtrim(m[2]) : DATABASE_DIR;
	let real = realpath(`${c.root}${dir}`) ?? `${c.root}${dir}`;
	return index(real, `${c.root}/tmp/`) == 0 || index(real, `${c.root}/var/`) == 0;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${CLI}`));
	let has_vnstati = !!stat(`${c.root}${VNSTATI}`);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]vnstat`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'vnstat' })?.vnstat;
	let instances = [];
	let running = false;
	for (let name, inst in svc?.instances ?? {}) {
		let up = !!inst?.running;
		if (up)
			running = true;
		push(instances, {
			name,
			running: up,
			pid: type(inst?.pid) == 'int' ? inst.pid : null
		});
	}

	let db_interfaces = [];
	for (let line in split(installed ? trim(c.run([ CLI, '--dbiflist', '1' ]) ?? '') : '', '\n'))
		if (valid_iface(trim(line)))
			push(db_interfaces, trim(line));

	let job = job_status(c, 'vnstat2');
	delete job.log;

	return {
		installed,
		has_vnstati,
		enabled,
		running,
		db_interfaces,
		volatile: volatile_database(c),
		instances,
		job
	};
}

// One list of one interface: the whole database can be larger than a ubus message.
function traffic(ctx, iface, period) {
	if (!valid_iface(iface) || type(period) != 'string' || !exists(PERIODS, period))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let limit = PERIODS[period][1];
	let found = parse_json(c.run([ CLI, '--json', PERIODS[period][0], `${limit}`, iface ]))?.interfaces?.[0]?.traffic;
	if (!found)
		return STATUS.NOT_FOUND;
	let number = (v) => (type(v) == 'int' || type(v) == 'double') ? v : 0;
	let entries = [];
	for (let e in slice(found[period] ?? [], -limit))
		push(entries, { date: e.date, time: e.time, rx: number(e.rx), tx: number(e.tx) });
	return {
		iface,
		period,
		total: { rx: number(found.total?.rx), tx: number(found.total?.tx) },
		entries
	};
}

function graph(ctx, iface, mode, dark) {
	if (!valid_iface(iface) || type(mode) != 'string' || !exists(GRAPHS, mode))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	if (!stat(`${c.root}${VNSTATI}`))
		return { available: false, png_base64: '' };
	let raw = c.run([
		VNSTATI, ...GRAPHS[mode], '-i', iface,
		// no title, no frame and no background: the page has its own
		'-nh', '-ne', '--transparent', '1', '--invert-colors', dark ? '1' : '0',
		'-o', '-'
	]);
	if (type(raw) != 'string' || length(raw) < 8 || substr(raw, 1, 3) != 'PNG')
		return { available: false, png_base64: '' };
	return { available: true, png_base64: b64enc(raw) };
}

function remove_iface(ctx, iface) {
	if (!valid_iface(iface))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let code = c.spawn([ CLI, '--remove', '-i', iface, '--force' ]);
	return { ok: code == 0, iface };
}

function reset_iface(ctx, iface) {
	if (!valid_iface(iface))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	c.spawn([ CLI, '--remove', '-i', iface, '--force' ]);
	let code = c.spawn([ CLI, '--add', '--force', '-i', iface ]);
	return { ok: code == 0, iface };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'vnstat2', [ INIT, action ]);
}

export { status, traffic, graph, remove_iface, reset_iface, service };
