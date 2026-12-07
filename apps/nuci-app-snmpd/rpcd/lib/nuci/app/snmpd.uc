// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lsdir, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/snmpd';
const DAEMON = '/usr/sbin/snmpd';
const APK_DB = '/lib/apk/db/installed';
const MIB_DIR = '/usr/share/snmp/mibs';
const MIB_RE = /^[A-Za-z0-9._-]+MIB\.(mib|my|txt)$/i;
const MAX_MIB_BYTES = 524288;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function detect_ssl_v3(root) {
	let raw = readfile(`${root}${APK_DB}`);
	if (type(raw) != 'string')
		return false;
	for (let line in split(raw, '\n')) {
		if (line == 'P:snmpd-ssl' || line == 'P:libnetsnmp-ssl')
			return true;
	}
	return false;
}

function list_mibs(root) {
	let out = [];
	let dir = `${root}${MIB_DIR}`;
	for (let entry in lsdir(dir) ?? []) {
		if (!match(entry, MIB_RE))
			continue;
		let st = lstat(`${dir}/${entry}`);
		if (st && st.type == 'file')
			push(out, entry);
	}
	return sort(out);
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]snmpd`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'snmpd' })?.snmpd;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'snmpd');
	delete job.log;
	return {
		installed,
		enabled,
		running,
		pid,
		has_ssl_v3: detect_ssl_v3(c.root),
		mibs: list_mibs(c.root),
		job
	};
}

function mib(ctx, name) {
	if (type(name) != 'string' || !match(name, MIB_RE) || index(name, '..') >= 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let full = `${c.root}${MIB_DIR}/${name}`;
	let st = lstat(full);
	if (!st)
		return STATUS.NOT_FOUND;
	if (st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let raw = readfile(full, MAX_MIB_BYTES + 1);
	if (raw == null)
		return STATUS.NOT_FOUND;
	let truncated = length(raw) > MAX_MIB_BYTES;
	return {
		name,
		content: truncated ? substr(raw, 0, MAX_MIB_BYTES) : raw,
		size: st.size,
		truncated
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'snmpd', [ INIT, action ]);
}

export { status, mib, service };
