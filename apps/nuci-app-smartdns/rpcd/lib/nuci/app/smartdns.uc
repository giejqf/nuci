// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, glob, lstat, mkdir, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/smartdns';
const DAEMON = '/usr/sbin/smartdns';
// uhttpd refuses /ubus bodies over 64 KiB, JSON escapes included: a longer
// file could be read but never written back.
const MAX_FILE_BYTES = 61440;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable', 'updatefiles' ];

const FILES = {
	custom: '/etc/smartdns/custom.conf',
	address: '/etc/smartdns/address.conf',
	blacklist: '/etc/smartdns/blacklist-ip.conf',
	forwarding: '/etc/smartdns/domain-forwarding.list',
	block: '/etc/smartdns/domain-block.list'
};

function check_dnsmasq_forward(c) {
	try {
		let port = null;
		let auto_set = false;
		c.uci?.foreach('smartdns', 'smartdns', (s) => {
			if (port == null) {
				port = s?.port ?? '53';
				auto_set = (s?.auto_set_dnsmasq ?? '1') == '1';
			}
		});
		if (!auto_set || port == '53' || !port)
			return null;
		let target = `127.0.0.1#${port}`;
		let found = false;
		c.uci?.foreach('dhcp', 'dnsmasq', (s) => {
			let srv = s?.server;
			if (type(srv) == 'array') {
				if (index(srv, target) >= 0)
					found = true;
			} else if (type(srv) == 'string' && srv == target) {
				found = true;
			}
		});
		return found;
	} catch (e) {
		return null;
	}
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]smartdns`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'smartdns' })?.smartdns;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'smartdns');
	delete job.log;
	return {
		installed,
		enabled,
		running,
		pid,
		dnsmasq_forwarded: running ? check_dnsmasq_forward(c) : null,
		job
	};
}

function get_file(ctx, name) {
	let rel = type(name) == 'string' ? FILES[name] : null;
	if (!rel)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let full = `${c.root}${rel}`;
	let st = lstat(full);
	if (!st)
		return { name, path: rel, content: '', size: 0, truncated: false };
	if (st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let raw = readfile(full, MAX_FILE_BYTES + 1);
	if (raw == null)
		return STATUS.NOT_FOUND;
	let truncated = length(raw) > MAX_FILE_BYTES;
	return {
		name,
		path: rel,
		content: truncated ? substr(raw, 0, MAX_FILE_BYTES) : raw,
		size: st.size,
		truncated
	};
}

function write_file(ctx, name, content) {
	let rel = type(name) == 'string' ? FILES[name] : null;
	if (!rel)
		return STATUS.INVALID_ARGUMENT;
	if (type(content) != 'string' || length(content) > MAX_FILE_BYTES || index(content, '\0') >= 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let dir = `${c.root}/etc/smartdns`;
	let dir_st = lstat(dir);
	if (!dir_st)
		mkdir(dir, 0o755);
	else if (dir_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;
	let target = `${c.root}${rel}`;
	let st = lstat(target);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let trimmed = trim(content);
	let normalized = length(trimmed) > 0 ? replace(trimmed, /\r\n/gs, '\n') + '\n' : '';
	if (length(normalized) > MAX_FILE_BYTES)
		return STATUS.INVALID_ARGUMENT;
	let tmp = `${target}.nuci.tmp`;
	// An emptied file writes 0 bytes; only null is an error.
	if (writefile(tmp, normalized) == null)
		return STATUS.UNKNOWN_ERROR;
	// custom.conf may hold proxy credentials: keep the file's own mode.
	chmod(tmp, st ? st.mode & 0o777 : 0o600);
	if (!rename(tmp, target)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}
	return { ok: true, name, size: length(normalized) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'smartdns', [ INIT, action ]);
}

export { status, get_file, write_file, service };
