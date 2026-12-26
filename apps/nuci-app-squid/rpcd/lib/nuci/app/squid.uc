// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, chown, glob, lstat, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/squid';
const DAEMON = '/usr/sbin/squid';
const SQUID_DIR = '/etc/squid';
const SAFE_PATH_RE = /^\/etc\/squid\/[A-Za-z0-9._-]+$/s;
const MAX_FILE_BYTES = 524288;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const DEFAULTS = {
	config_file: '/etc/squid/squid.conf',
	mime_table: '/etc/squid/mime.conf'
};

function is_safe_squid_path(path) {
	return type(path) == 'string' && !!match(path, SAFE_PATH_RE) && index(path, '..') < 0;
}

function read_uci_paths(c) {
	let cfg = DEFAULTS.config_file;
	let mime = DEFAULTS.mime_table;
	let u = c.uci;
	if (u) {
		let cval = u.get('squid', 'squid', 'config_file');
		let mval = u.get('squid', 'squid', 'mime_table');
		if (type(cval) == 'string' && cval != '')
			cfg = cval;
		if (type(mval) == 'string' && mval != '')
			mime = mval;
	}
	return { config_file: cfg, mime_table: mime };
}

function parse_squid_version(raw) {
	if (type(raw) != 'string')
		return { version: null, options: [] };
	let version = null;
	let m = match(raw, /Squid Cache:\s*Version\s+([^\r\n]+)/s);
	if (m)
		version = trim(m[1]);
	let options = [];
	let seen = {};
	for (let tok in split(raw, /\s+/s)) {
		let cleaned = replace(tok, /^'+|'+$/gs, '');
		if (index(cleaned, '--') == 0 && !seen[cleaned]) {
			seen[cleaned] = true;
			push(options, cleaned);
		}
	}
	return { version, options };
}

// "squid -v" takes a third of a second and pages poll the status: ask each
// installed binary once.
let build = {};

function build_info(c) {
	let st = stat(`${c.root}${DAEMON}`);
	if (!st)
		return { version: null, options: [] };
	let key = `${c.root}:${st.inode}:${st.mtime}:${st.size}`;
	if (build.key != key) {
		let info = parse_squid_version(c.run([ DAEMON, '-v' ]));
		if (!info.version)
			return info;
		build = { key, info };
	}
	return build.info;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]squid`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'squid' })?.squid;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let info = build_info(c);
	let paths = read_uci_paths(c);
	let job = job_status(c, 'squid');
	delete job.log;

	return {
		installed,
		enabled,
		running,
		pid,
		version: info.version,
		has_icmp: index(info.options, '--enable-icmp') >= 0,
		has_ssl_crtd: index(info.options, '--enable-ssl-crtd') >= 0,
		config_file: paths.config_file,
		mime_table: paths.mime_table,
		job
	};
}

function resolve_target(c, target) {
	if (target != 'config_file' && target != 'mime_table')
		return null;
	let paths = read_uci_paths(c);
	let rel = paths[target];
	if (!is_safe_squid_path(rel))
		return { error: STATUS.INVALID_ARGUMENT };
	return { path: rel, full: `${c.root}${rel}` };
}

function get_file(ctx, target) {
	let c = context(ctx);
	let resolved = resolve_target(c, target);
	if (!resolved)
		return STATUS.INVALID_ARGUMENT;
	if (resolved.error)
		return resolved.error;
	let dir_st = lstat(`${c.root}${SQUID_DIR}`);
	if (!dir_st || dir_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;
	let st = lstat(resolved.full);
	if (!st)
		return { target, path: resolved.path, content: '', size: 0, truncated: false };
	if (st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let raw = readfile(resolved.full, MAX_FILE_BYTES + 1);
	if (raw == null)
		return STATUS.NOT_FOUND;
	let truncated = length(raw) > MAX_FILE_BYTES;
	return {
		target,
		path: resolved.path,
		content: truncated ? substr(raw, 0, MAX_FILE_BYTES) : raw,
		size: st.size,
		truncated
	};
}

function write_file(ctx, target, content) {
	if (type(content) != 'string')
		return STATUS.INVALID_ARGUMENT;
	let normalized = replace(content, /\r\n/gs, '\n');
	if (length(normalized) > MAX_FILE_BYTES)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let resolved = resolve_target(c, target);
	if (!resolved)
		return STATUS.INVALID_ARGUMENT;
	if (resolved.error)
		return resolved.error;
	let dir_st = lstat(`${c.root}${SQUID_DIR}`);
	if (!dir_st || dir_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;
	let st = lstat(resolved.full);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	// rpcd creates files as 0600: keep who may read the file (squid itself
	// does not run as root).
	let tmp = `${resolved.full}.nuci.tmp`;
	if (writefile(tmp, normalized) != length(normalized) ||
	    (st && !chown(tmp, st.uid, st.gid)) ||
	    !chmod(tmp, st ? st.mode & 0o777 : 0o644) ||
	    !rename(tmp, resolved.full)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}
	return { ok: true, target, path: resolved.path, bytes: length(normalized) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'squid', [ INIT, action ]);
}

export { status, get_file, write_file, service, parse_squid_version, is_safe_squid_path };
