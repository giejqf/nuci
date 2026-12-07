// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, glob, lstat, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/unbound';
const DAEMON = '/usr/sbin/unbound';
const CONTROL = '/usr/sbin/unbound-control';
const GENERATED_CONF = '/var/lib/unbound/unbound.conf';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const MAX_BYTES = 65536;

const FILES = {
	srv: { path: '/etc/unbound/unbound_srv.conf', dir: '/etc/unbound', writable: true },
	ext: { path: '/etc/unbound/unbound_ext.conf', dir: '/etc/unbound', writable: true },
	manual: { path: '/etc/unbound/unbound.conf', dir: '/etc/unbound', writable: true },
	generated: { path: GENERATED_CONF, dir: '/var/lib/unbound', writable: false }
};

function clip(text, max_len) {
	if (type(text) != 'string')
		return '';
	if (length(text) <= max_len)
		return text;
	return substr(text, 0, max_len) + '\n... (truncated)';
}

function tail_lines(text, max_lines) {
	if (type(text) != 'string' || length(text) == 0)
		return '';
	let lines = split(trim(text), '\n');
	if (length(lines) <= max_lines)
		return join('\n', lines);
	return join('\n', slice(lines, length(lines) - max_lines));
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let has_control = !!stat(`${c.root}${CONTROL}`);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]unbound`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'unbound' })?.unbound;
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
	let job = job_status(c, 'unbound');
	delete job.log;

	return { installed, enabled, running, has_control, instances, job };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'unbound', [ INIT, action ]);
}

function stats(ctx) {
	let c = context(ctx);
	let has_control = !!stat(`${c.root}${CONTROL}`);
	let svc = c.ubus?.call('service', 'list', { name: 'unbound' })?.unbound;
	let running = false;
	for (let _, inst in svc?.instances ?? {}) {
		if (inst?.running)
			running = true;
	}

	let stats_out = '';
	let local_zones = '';
	let local_data = '';
	if (has_control && running && stat(`${c.root}${GENERATED_CONF}`)) {
		stats_out = clip(c.run([ CONTROL, '-c', GENERATED_CONF, 'stats_noreset' ]) ?? '', MAX_BYTES);
		local_zones = clip(c.run([ CONTROL, '-c', GENERATED_CONF, 'list_local_zones' ]) ?? '', MAX_BYTES);
		local_data = clip(c.run([ CONTROL, '-c', GENERATED_CONF, 'list_local_data' ]) ?? '', MAX_BYTES);
	}

	let log_raw = c.run([ '/sbin/logread', '-e', 'unbound:' ]) ?? '';
	let log = tail_lines(log_raw, 120);

	return {
		has_control,
		running,
		stats: stats_out,
		local_zones,
		local_data,
		log
	};
}

function read_file(ctx, name) {
	if (type(name) != 'string' || !exists(FILES, name))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let spec = FILES[name];
	let dir_st = lstat(`${c.root}${spec.dir}`);
	if (!dir_st || dir_st.type != 'directory')
		return { name, path: spec.path, writable: spec.writable, exists: false, content: '' };

	let full = `${c.root}${spec.path}`;
	let st = lstat(full);
	if (!st)
		return { name, path: spec.path, writable: spec.writable, exists: false, content: '' };
	if (st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	if (st.size > MAX_BYTES)
		return { name, path: spec.path, writable: spec.writable, exists: true, truncated: true, content: clip(readfile(full, MAX_BYTES) ?? '', MAX_BYTES) };
	return {
		name,
		path: spec.path,
		writable: spec.writable,
		exists: true,
		truncated: false,
		content: readfile(full) ?? ''
	};
}

function write_file(ctx, name, content) {
	if (type(name) != 'string' || !exists(FILES, name))
		return STATUS.INVALID_ARGUMENT;
	let spec = FILES[name];
	if (!spec.writable || type(content) != 'string')
		return STATUS.INVALID_ARGUMENT;
	if (length(content) > MAX_BYTES || index(content, '\0') >= 0)
		return STATUS.INVALID_ARGUMENT;

	let c = context(ctx);
	let dir_st = lstat(`${c.root}${spec.dir}`);
	if (!dir_st || dir_st.type != 'directory')
		return STATUS.NOT_FOUND;

	let full = `${c.root}${spec.path}`;
	let st = lstat(full);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;

	let normalized = replace(content, '\r\n', '\n');
	if (length(normalized) > 0 && substr(normalized, -1) != '\n')
		normalized += '\n';

	let tmp = `${full}.nuci.tmp.${time()}`;
	if (writefile(tmp, normalized) === null)
		return STATUS.UNKNOWN_ERROR;
	chmod(tmp, 0o600);
	if (!rename(tmp, full)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}
	return { saved: true, path: spec.path, bytes: length(normalized) };
}

export { status, service, stats, read_file, write_file };
