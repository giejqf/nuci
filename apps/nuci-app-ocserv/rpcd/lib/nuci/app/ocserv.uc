// SPDX-License-Identifier: Apache-2.0
'use strict';

import {
	chmod,
	glob,
	lstat,
	mkdtemp,
	popen,
	readfile,
	rename,
	rmdir,
	stat,
	unlink,
	writefile
} from 'fs';
import { context, shell_quote } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/ocserv';
const DAEMON = '/usr/sbin/ocserv';
const OCCTL = '/usr/bin/occtl';
const OCPASSWD = '/usr/bin/ocpasswd';
const CA_PATH = '/etc/ocserv/ca.pem';
const TEMPLATE_PATH = '/etc/ocserv/ocserv.conf.template';
const MAX_CA_BYTES = 32768;
const MAX_TEMPLATE_BYTES = 65536;
const MAX_USERS = 256;

const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	// The init script's reload only rewrites the generated files; occtl makes the
	// running server read them, without dropping its sessions.
	reload: [ '/bin/sh', '-c', `${INIT} reload && ${OCCTL} reload` ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ]
};

function read_regular_file(path, max_bytes) {
	let st = lstat(path);
	if (!st || st.type != 'file')
		return null;
	let raw = readfile(path, max_bytes + 1);
	if (raw == null)
		return null;
	let truncated = length(raw) > max_bytes;
	return {
		content: truncated ? substr(raw, 0, max_bytes) : raw,
		size: st.size,
		truncated
	};
}

function parse_json_safe(raw) {
	if (type(raw) != 'string' || length(trim(raw)) == 0)
		return null;
	try {
		return json(trim(raw));
	} catch (e) {
		return null;
	}
}

function normalize_occtl_status(obj) {
	if (type(obj) != 'object')
		return null;
	return {
		state: type(obj.Status) == 'string' ? obj.Status : 'unknown',
		uptime: type(obj.uptime) == 'int' ? obj.uptime : 0,
		active_sessions: type(obj['Active sessions']) == 'int' ? obj['Active sessions'] : 0,
		total_sessions: type(obj['Total sessions']) == 'int' ? obj['Total sessions'] : 0,
		auth_failures: type(obj['Total authentication failures']) == 'int' ? obj['Total authentication failures'] : 0,
		banned_ips: type(obj['IPs in ban list']) == 'int' ? obj['IPs in ban list'] : 0
	};
}

// occtl lists no traffic per session; the session's tunnel device counts it.
function device_bytes(c, device, counter) {
	if (type(device) != 'string' || length(device) > 15 || !match(device, /^[A-Za-z0-9_-]+$/s))
		return null;
	let raw = readfile(`${c.root}/sys/class/net/${device}/statistics/${counter}`, 32);
	return raw != null && match(trim(raw), /^[0-9]+$/s) ? +trim(raw) : null;
}

function normalize_user(c, entry) {
	if (type(entry) != 'object')
		return null;
	let id = type(entry.ID) == 'int' ? entry.ID : int(entry.ID);
	if (id == null || id <= 0)
		return null;
	return {
		id,
		username: '' + (entry.Username ?? entry.User ?? ''),
		group: '' + (entry.Groupname ?? entry.Group ?? ''),
		vpn_ipv4: '' + (entry.IPv4 ?? ''),
		vpn_ipv6: '' + (entry.IPv6 ?? ''),
		remote_ip: '' + (entry['Remote IP'] ?? ''),
		device: '' + (entry.Device ?? ''),
		connected_at: type(entry.raw_connected_at) == 'int' ? entry.raw_connected_at : null,
		cipher: '' + (entry['TLS ciphersuite'] ?? ''),
		status: '' + (entry.State ?? ''),
		rx_bytes: device_bytes(c, entry.Device, 'rx_bytes'),
		tx_bytes: device_bytes(c, entry.Device, 'tx_bytes')
	};
}

function parse_occtl_users(c, raw) {
	let parsed = parse_json_safe(raw);
	let list = type(parsed) == 'array' ? parsed : (type(parsed?.users) == 'array' ? parsed.users : []);
	let out = [];
	for (let entry in list) {
		if (length(out) >= MAX_USERS)
			break;
		let u = normalize_user(c, entry);
		if (u)
			push(out, u);
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let svc = c.ubus?.call('service', 'list', { name: 'ocserv' })?.ocserv;
	let running = false;
	let pid = null;
	for (let name, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let occtl = null;
	let users = [];
	if (running) {
		occtl = normalize_occtl_status(parse_json_safe(c.run([ OCCTL, '--json', 'show', 'status' ])));
		users = parse_occtl_users(c, c.run([ OCCTL, '--json', 'show', 'users' ]));
	}
	let ca = read_regular_file(`${c.root}${CA_PATH}`, MAX_CA_BYTES);
	let job = job_status(c, 'ocserv');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]ocserv`) ?? []) > 0,
		running,
		pid,
		has_ipv6: !!stat(`${c.root}/proc/net/ipv6_route`),
		occtl,
		users,
		ca_pem: ca ? ca.content : '',
		job
	};
}

function template(ctx) {
	let c = context(ctx);
	let file = read_regular_file(`${c.root}${TEMPLATE_PATH}`, MAX_TEMPLATE_BYTES);
	if (!file)
		return STATUS.NOT_FOUND;
	return {
		path: TEMPLATE_PATH,
		content: file.content,
		size: file.size,
		truncated: file.truncated
	};
}

function write_template(ctx, content) {
	if (type(content) != 'string')
		return STATUS.INVALID_ARGUMENT;
	if (length(content) == 0 || length(content) > MAX_TEMPLATE_BYTES || index(content, '\0') >= 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let target = `${c.root}${TEMPLATE_PATH}`;
	let st = lstat(target);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let normalized = replace(trim(content), /\r\n/gs, '\n') + '\n';
	if (length(normalized) > MAX_TEMPLATE_BYTES)
		return STATUS.INVALID_ARGUMENT;
	let tmp = `${target}.nuci.tmp`;
	let ok = writefile(tmp, normalized);
	if (!ok)
		return STATUS.UNKNOWN_ERROR;
	chmod(tmp, 0o600);
	if (!rename(tmp, target)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}
	return { ok: true, size: length(normalized) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index([ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ], action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'ocserv', ACTIONS[action]);
}

function disconnect(ctx, id) {
	if (type(id) != 'int' || id <= 0 || id > 2147483647)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let out = c.run([ OCCTL, 'disconnect', 'id', `${id}` ]);
	if (out == null)
		return STATUS.UNKNOWN_ERROR;
	return { ok: true, id };
}

function valid_username(name) {
	return type(name) == 'string' && length(name) > 0 && length(name) <= 64 && !!match(name, /^[A-Za-z0-9_][A-Za-z0-9._@-]*$/s);
}

function valid_password(pw) {
	return type(pw) == 'string' && length(pw) > 0 && length(pw) <= 128 &&
		index(pw, '\0') < 0 && index(pw, '\n') < 0 && index(pw, '\r') < 0;
}

function hash_password(ctx, username, password) {
	if (!valid_username(username) || !valid_password(password))
		return STATUS.INVALID_ARGUMENT;
	if (ctx?.hash_password)
		return ctx.hash_password(username, password);
	let dir = mkdtemp('/tmp/nuci-ocpw-XXXXXX');
	if (!dir)
		return STATUS.UNKNOWN_ERROR;
	let file = `${dir}/ocpasswd`;
	let hash = null;
	try {
		writefile(file, '');
		chmod(file, 0o600);
		let p = popen(`${shell_quote(OCPASSWD)} -c ${shell_quote(file)} ${shell_quote(username)} >/dev/null 2>&1`, 'w');
		if (p) {
			p.write(`${password}\n${password}\n`);
			let rc = p.close();
			if (rc == 0) {
				let raw = readfile(file, 4096);
				for (let line in split(raw ?? '', '\n')) {
					let parts = split(trim(line), ':');
					if (length(parts) >= 3 && parts[0] == username && length(parts[2]) > 0) {
						hash = parts[2];
						break;
					}
				}
			}
		}
	} catch (e) {
		hash = null;
	}
	unlink(file);
	rmdir(dir);
	if (!hash)
		return STATUS.UNKNOWN_ERROR;
	return { hash };
}

export {
	status,
	template,
	write_template,
	service,
	disconnect,
	hash_password,
	parse_occtl_users,
	normalize_occtl_status
};
