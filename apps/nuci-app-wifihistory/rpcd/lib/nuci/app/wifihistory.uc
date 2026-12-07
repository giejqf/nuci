// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, mkdir, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/nuci-wifihistory';
const POLLER = '/usr/libexec/nuci/wifihistory-poll';
const HISTORY_DIR = '/var/lib/nuci-wifihistory';
const HISTORY_FILE = `${HISTORY_DIR}/history.json`;
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];

function read_history(c) {
	let dir_st = lstat(`${c.root}${HISTORY_DIR}`);
	if (!dir_st || dir_st.type != 'directory')
		return [];
	let full = `${c.root}${HISTORY_FILE}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return [];
	let raw = readfile(full, 524288);
	if (type(raw) != 'string' || !length(trim(raw)))
		return [];
	let parsed;
	try {
		parsed = json(raw);
	} catch (e) {
		return [];
	}
	if (type(parsed) != 'object')
		return [];

	let list = [];
	for (let mac, entry in parsed) {
		if (type(entry) != 'object')
			continue;
		push(list, {
			mac: type(entry.mac) == 'string' ? entry.mac : mac,
			hostname: type(entry.hostname) == 'string' ? entry.hostname : '',
			ipv4: type(entry.ipv4) == 'string' ? entry.ipv4 : '',
			network: type(entry.network) == 'string' ? entry.network : '',
			ifname: type(entry.ifname) == 'string' ? entry.ifname : '',
			connected: !!entry.connected,
			signal: type(entry.signal) == 'int' ? entry.signal : 0,
			noise: type(entry.noise) == 'int' ? entry.noise : 0,
			first_seen: type(entry.first_seen) == 'int' ? entry.first_seen : 0,
			last_seen: type(entry.last_seen) == 'int' ? entry.last_seen : 0
		});
	}
	return sort(list, (a, b) => b.last_seen - a.last_seen);
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${POLLER}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]nuci-wifihistory`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'nuci-wifihistory' })?.['nuci-wifihistory'];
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
	let history = read_history(c);
	let job = job_status(c, 'wifihistory');
	delete job.log;

	return { installed, enabled, running, instances, history, job };
}

function poll(ctx) {
	let c = context(ctx);
	if (!stat(`${c.root}${POLLER}`))
		return STATUS.NOT_FOUND;
	let code = c.spawn([ '/usr/bin/ucode', POLLER ]);
	return { ok: code == 0, history: read_history(c) };
}

function clear(ctx) {
	let c = context(ctx);
	let dir_full = `${c.root}${HISTORY_DIR}`;
	let dir_st = lstat(dir_full);
	if (!dir_st) {
		mkdir(dir_full, 0o755);
		dir_st = lstat(dir_full);
	}
	if (!dir_st || dir_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;

	let full = `${c.root}${HISTORY_FILE}`;
	let st = lstat(full);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;

	let tmp = `${full}.nuci.tmp.${time()}`;
	if (writefile(tmp, '{}\n') === null)
		return STATUS.UNKNOWN_ERROR;
	if (!rename(tmp, full)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}
	return { ok: true };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'wifihistory', [ INIT, action ]);
}

export { status, poll, clear, service };
