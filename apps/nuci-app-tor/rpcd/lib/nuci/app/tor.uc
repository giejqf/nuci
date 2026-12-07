// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lsdir, lstat, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const TOR_INIT = '/etc/init.d/tor';
const TOR_HS_INIT = '/etc/init.d/tor-hs';
const DAEMON = '/usr/sbin/tor';
const TOR_DIR = '/etc/tor';
const CUSTOM_PATH = '/etc/tor/torrc_custom';
const DEFAULT_HS_DIR = '/etc/tor/hidden_service';
const SAFE_NAME_RE = /^[A-Za-z0-9._-]+$/;
const MAX_BYTES = 131072;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function list_onion_services(c) {
	let hs_dir = DEFAULT_HS_DIR;
	if (c.uci) {
		let d = c.uci.get('tor-hs', 'common', 'HSDir');
		if (type(d) == 'string' && index(d, '/') == 0 && index(d, '..') < 0)
			hs_dir = d;
	}
	let full_dir = `${c.root}${hs_dir}`;
	let st = lstat(full_dir);
	if (!st || st.type != 'directory')
		return [];
	let out = [];
	for (let name in sort(lsdir(full_dir) ?? [])) {
		if (!match(name, SAFE_NAME_RE))
			continue;
		let host_file = `${full_dir}/${name}/hostname`;
		let hst = lstat(host_file);
		if (!hst || hst.type != 'file')
			continue;
		let host = trim(readfile(host_file, 256) ?? '');
		if (host != '')
			push(out, { name, hostname: host });
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${TOR_INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]tor`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'tor' })?.tor;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'tor');
	delete job.log;

	return {
		installed,
		enabled,
		running,
		pid,
		onion_services: list_onion_services(c),
		job
	};
}

function get_custom(ctx) {
	let c = context(ctx);
	let dir_st = lstat(`${c.root}${TOR_DIR}`);
	if (!dir_st || dir_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;
	let full = `${c.root}${CUSTOM_PATH}`;
	let st = lstat(full);
	if (!st)
		return { path: CUSTOM_PATH, content: '', exists: false };
	if (st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let raw = readfile(full, MAX_BYTES);
	return { path: CUSTOM_PATH, content: raw ?? '', exists: true };
}

function write_custom(ctx, content) {
	if (type(content) != 'string')
		return STATUS.INVALID_ARGUMENT;
	let normalized = replace(content, /\r\n/g, '\n');
	if (length(normalized) > MAX_BYTES)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let dir_st = lstat(`${c.root}${TOR_DIR}`);
	if (!dir_st || dir_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;
	let full = `${c.root}${CUSTOM_PATH}`;
	let st = lstat(full);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let tmp = `${full}.nuci.tmp`;
	if (writefile(tmp, normalized) == null)
		return STATUS.UNKNOWN_ERROR;
	if (!rename(tmp, full)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}
	return { ok: true, path: CUSTOM_PATH, bytes: length(normalized) };
}

function service(ctx, action, target) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	let t = target ?? 'tor';
	if (t != 'tor' && t != 'tor-hs')
		return STATUS.INVALID_ARGUMENT;
	let init = t == 'tor-hs' ? TOR_HS_INIT : TOR_INIT;
	return start(context(ctx), 'tor', [ init, action ]);
}

export { status, get_custom, write_custom, service };
