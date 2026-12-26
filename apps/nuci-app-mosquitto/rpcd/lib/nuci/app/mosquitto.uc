// SPDX-License-Identifier: Apache-2.0
'use strict';

import { open, lstat, mkdir, chmod, glob, readlink } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const HOME = '/etc/nuci-mosquitto';
const GENERATED = '/tmp/mosquitto.generated.conf';
const STOCK_CONF = '/etc/mosquitto/mosquitto.conf';
const UCI_PATH = '/etc/config/mosquitto';
const LOG_DESTS = [ 'stderr', 'stdout', 'syslog', 'topic', 'none' ];
const PROTOCOLS = [ 'mqtt', 'websockets' ];
const TLS_VERSIONS = [ 'tlsv1.1', 'tlsv1.2', 'tlsv1.3' ];
const START_TYPES = [ 'automatic', 'lazy', 'once' ];

function flag(v) {
	if (v == null || v == '')
		return '';
	if (index([ '1', 'yes', 'true', 'on', 'enabled' ], v) >= 0)
		return '1';
	if (index([ '0', 'no', 'false', 'off', 'disabled' ], v) >= 0)
		return '0';
	return null;
}

function words(v) {
	if (type(v) == 'array')
		return filter(map(v, (s) => trim(type(s) == 'string' ? s : '')), (s) => length(s) > 0);
	if (type(v) == 'string' && trim(v) != '')
		return split(trim(v), /[[:space:]]+/s);
	return [];
}

function uint_ok(v, min_, max_) {
	if (v == null || v == '')
		return true;
	if (type(v) != 'string' || !match(v, /^(0|[1-9][0-9]{0,9})$/s))
		return false;
	let n = +v;
	return n >= min_ && n <= max_;
}

function token_ok(v, max_) {
	if (v == null || v == '')
		return true;
	return type(v) == 'string' && length(v) <= max_ &&
		!match(v, /[[:space:][:cntrl:]"'`\\$;&|<>]/s);
}

function password_ok(v) {
	if (v == null || v == '')
		return true;
	return type(v) == 'string' && length(v) <= 256 && !match(v, /[[:cntrl:]]/s);
}

function path_ok(v, trailing_slash) {
	if (v == null || v == '')
		return true;
	if (type(v) != 'string' || length(v) > 255 || substr(v, 0, 1) != '/')
		return false;
	if (trailing_slash && substr(v, -1) != '/')
		return false;
	if (!match(v, /^\/[A-Za-z0-9_.\/+-]*$/s))
		return false;
	return index(split(v, '/'), '..') < 0;
}

function filename_ok(v) {
	if (v == null || v == '')
		return true;
	return type(v) == 'string' && length(v) <= 128 &&
		match(v, /^[A-Za-z0-9][A-Za-z0-9_.-]*$/s) != null &&
		v != '.' && v != '..';
}

function host_ok(v) {
	if (type(v) != 'string' || !length(v) || length(v) > 253)
		return false;
	if (iptoarr(v) != null)
		return true;
	return match(v, /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/s) != null;
}

function address_ok(v) {
	if (type(v) != 'string' || !length(v) || length(v) > 265 || match(v, /[[:space:][:cntrl:]]/s))
		return false;
	let m = match(v, /^\[([^\]]+)\](:([0-9]+))?$/s);
	if (m) {
		if (iptoarr(m[1]) == null)
			return false;
		return m[3] == null || uint_ok(m[3], 1, 65535);
	}
	if (iptoarr(v) != null)
		return true;
	let parts = split(v, ':');
	if (length(parts) == 2)
		return host_ok(parts[0]) && uint_ok(parts[1], 1, 65535);
	if (length(parts) == 1)
		return host_ok(parts[0]);
	return false;
}

function topic_ok(v) {
	if (type(v) != 'string')
		return false;
	let s = trim(v);
	if (!length(s) || length(s) > 256 || match(s, /[[:cntrl:]]/s))
		return false;
	let parts = split(s, /[[:space:]]+/s);
	if (length(parts) < 1 || length(parts) > 5)
		return false;
	if (length(parts) >= 2 && index([ 'in', 'out', 'both' ], parts[1]) < 0)
		return false;
	if (length(parts) >= 3 && index([ '0', '1', '2' ], parts[2]) < 0)
		return false;
	return true;
}

function rows(ctx) {
	let out = [];
	for (let kind in [ 'owrt', 'mosquitto', 'persistence', 'listener', 'bridge' ])
		context(ctx).uci?.foreach('mosquitto', kind, (r) => {
			if (length(out) < 130)
				push(out, r);
		});
	return out;
}

function use_uci(ctx) {
	for (let r in rows(ctx))
		if (r['.type'] == 'owrt')
			return flag(r.use_uci) == '1';
	return false;
}

function issues(ctx) {
	let all = rows(ctx);
	let out = [];
	function bad(id, field, code) {
		if (length(out) < 64)
			push(out, { id, field, code });
	}
	if (length(all) > 128)
		bad('', '', 'limit');

	let listeners = 0;
	let bridges = 0;
	let bridge_names = [];

	for (let r in all) {
		let id = r['.name'] ?? '';
		let kind = r['.type'] ?? '';
		if (kind == 'owrt') {
			if (flag(r.use_uci) == null)
				bad(id, 'use_uci', 'value');
			if (flag(r.write_pid) == null)
				bad(id, 'write_pid', 'value');
		} else if (kind == 'mosquitto') {
			for (let d in words(r.log_dest))
				if (index(LOG_DESTS, d) < 0) {
					bad(id, 'log_dest', 'value');
					break;
				}
			for (let k in [ 'no_remote_access', 'allow_anonymous', 'per_listener_settings' ])
				if (flag(r[k]) == null)
					bad(id, k, 'value');
			for (let k in [ 'sys_interval', 'max_inflight_messages', 'max_queued_messages', 'max_queued_bytes' ])
				if (!uint_ok(r[k], 0, 2147483647))
					bad(id, k, 'value');
			if (!uint_ok(r.port, 1, 65535))
				bad(id, 'port', 'value');
			for (let k in [ 'password_file', 'acl_file' ])
				if (!path_ok(r[k], false))
					bad(id, k, 'value');
		} else if (kind == 'persistence') {
			for (let k in [ 'persistence', 'autosave_on_changes' ])
				if (flag(r[k]) == null)
					bad(id, k, 'value');
			if (!uint_ok(r.autosave_interval, 0, 2147483647))
				bad(id, 'autosave_interval', 'value');
			if (r.client_expiration != null && r.client_expiration != '' &&
				(type(r.client_expiration) != 'string' || !match(r.client_expiration, /^[1-9][0-9]{0,5}[hdwmy]$/s)))
				bad(id, 'client_expiration', 'value');
			if (!filename_ok(r.file))
				bad(id, 'file', 'value');
			if (!path_ok(r.location, true))
				bad(id, 'location', 'value');
		} else if (kind == 'listener') {
			listeners++;
			if (r.port == null || r.port == '' || !uint_ok(r.port, 1, 65535))
				bad(id, 'port', 'value');
			if (r.bind_address != null && r.bind_address != '' && !host_ok(r.bind_address))
				bad(id, 'bind_address', 'value');
			if (r.protocol != null && r.protocol != '' && index(PROTOCOLS, r.protocol) < 0)
				bad(id, 'protocol', 'value');
			if (!path_ok(r.http_dir, false))
				bad(id, 'http_dir', 'value');
			for (let k in [ 'use_username_as_clientid', 'require_certificate', 'use_identity_as_username' ])
				if (flag(r[k]) == null)
					bad(id, k, 'value');
			for (let k in [ 'cafile', 'capath', 'certfile', 'keyfile', 'crlfile' ])
				if (!path_ok(r[k], false))
					bad(id, k, 'value');
			if (r.tls_version != null && r.tls_version != '' && index(TLS_VERSIONS, r.tls_version) < 0)
				bad(id, 'tls_version', 'value');
			if (r.ciphers != null && r.ciphers != '' &&
				(type(r.ciphers) != 'string' || length(r.ciphers) > 256 || !match(r.ciphers, /^[A-Za-z0-9_.:@!+-]+$/s)))
				bad(id, 'ciphers', 'value');
			if (!token_ok(r.psk_hint, 128))
				bad(id, 'psk_hint', 'value');
		} else if (kind == 'bridge') {
			bridges++;
			if (type(r.connection) != 'string' || length(r.connection) > 64 ||
				!match(r.connection, /^[A-Za-z0-9_.-]+$/s))
				bad(id, 'connection', 'value');
			else if (index(bridge_names, r.connection) >= 0)
				bad(id, 'connection', 'duplicate');
			else
				push(bridge_names, r.connection);
			if (!address_ok(r.address))
				bad(id, 'address', 'value');
			let topics = type(r.topic) == 'array' ? r.topic : (type(r.topic) == 'string' && r.topic != '' ? [ r.topic ] : []);
			if (!length(topics) || length(topics) > 64) {
				bad(id, 'topic', length(topics) ? 'limit' : 'required');
			} else {
				for (let entry in topics)
					if (!topic_ok(entry)) {
						bad(id, 'topic', 'value');
						break;
					}
			}
			for (let k in [ 'cleansession', 'notifications', 'notifications_local_only', 'try_private' ])
				if (flag(r[k]) == null)
					bad(id, k, 'value');
			for (let k in [ 'notification_topic', 'remote_clientid', 'local_clientid', 'remote_username', 'identity' ])
				if (!token_ok(r[k], 128))
					bad(id, k, 'value');
			if (!password_ok(r.remote_password))
				bad(id, 'remote_password', 'value');
			if (r.psk != null && r.psk != '' &&
				(type(r.psk) != 'string' || length(r.psk) < 2 || length(r.psk) > 512 || length(r.psk) % 2 != 0 || !match(r.psk, /^[0-9A-Fa-f]+$/s)))
				bad(id, 'psk', 'value');
			let has_psk = type(r.psk) == 'string' && r.psk != '';
			let has_id = type(r.identity) == 'string' && r.identity != '';
			if (has_psk != has_id)
				bad(id, has_psk ? 'identity' : 'psk', 'required');
			for (let k in [ 'keepalive_interval', 'restart_timeout', 'idle_timeout', 'threshold' ])
				if (!uint_ok(r[k], 0, 2147483647))
					bad(id, k, 'value');
			if (r.start_type != null && r.start_type != '' && index(START_TYPES, r.start_type) < 0)
				bad(id, 'start_type', 'value');
			if (r.tls_version != null && r.tls_version != '' && index(TLS_VERSIONS, r.tls_version) < 0)
				bad(id, 'tls_version', 'value');
			for (let k in [ 'cafile', 'capath', 'certfile', 'keyfile' ])
				if (!path_ok(r[k], false))
					bad(id, k, 'value');
		}
	}
	if (listeners > 32 || bridges > 32)
		bad('', '', 'limit');
	return out;
}

function owner(ctx, s) {
	let c = context(ctx);
	return s?.uid == (c.root ? lstat(c.root)?.uid : 0);
}

function private_dir(ctx, path) {
	let c = context(ctx);
	let s = lstat(c.root + path);
	if (s && (s.type != 'directory' || !owner(c, s)))
		return false;
	if (!s && !mkdir(c.root + path, 448))
		return false;
	return chmod(c.root + path, 448);
}

function private_write(ctx, path, text) {
	let c = context(ctx);
	let d = lstat(c.root + HOME);
	if (d && (d.type != 'directory' || !owner(c, d)))
		return false;
	let s = lstat(c.root + path);
	if (s && (s.type != 'file' || !owner(c, s)))
		return false;
	let f = open(c.root + path, 'we', 384);
	if (!f)
		return false;
	let n = f.write(text);
	let closed = f.close();
	return n == length(text) && closed && chmod(c.root + path, 384);
}

function secure(ctx) {
	let c = context(ctx);
	let cfg = lstat(c.root + UCI_PATH);
	if (cfg && (cfg.type != 'file' || !owner(c, cfg) || !chmod(c.root + UCI_PATH, 384)))
		return false;
	if (!private_dir(c, HOME))
		return false;
	let gen = lstat(c.root + GENERATED);
	if (gen && (gen.type != 'file' || !owner(c, gen) || !chmod(c.root + GENERATED, 384)))
		return false;
	return true;
}

function engine(ctx, name) {
	let c = context(ctx);
	let out = { running: false, pid: null, present: false, valid: true, config_file: null };
	for (let key, v in c.ubus?.call('service', 'list', { name })?.[name]?.instances ?? {}) {
		out.present = true;
		if (index([ 'mosquitto', '/usr/sbin/mosquitto' ], v.command?.[0]) < 0)
			out.valid = false;
		if (v.running) {
			out.running = true;
			out.pid = v.pid;
			let ci = index(v.command ?? [], '-c');
			if (ci >= 0 && type(v.command[ci + 1]) == 'string')
				out.config_file = v.command[ci + 1];
		}
	}
	return out;
}

function foreign(ctx) {
	let c = context(ctx);
	let allowed = [ engine(c, 'mosquitto').pid, engine(c, 'nuci-mosquitto').pid ];
	for (let p in glob(c.root + '/proc/[0-9]*/exe') ?? [])
		if (readlink(p) == '/usr/sbin/mosquitto') {
			let parts = split(p, '/');
			let id = +parts[length(parts) - 2];
			if (index(allowed, id) < 0)
				return true;
		}
	return false;
}

function addresses(ctx) {
	let c = context(ctx);
	let out = [];
	function add(addr) {
		if (type(addr) == 'string' && iptoarr(addr) != null && index(out, addr) < 0 && length(out) < 32)
			push(out, addr);
	}
	for (let iface in c.ubus?.call('network.interface', 'dump', {})?.interface ?? []) {
		for (let entry in iface['ipv4-address'] ?? [])
			add(entry.address);
		for (let entry in iface['ipv6-address'] ?? [])
			add(entry.address);
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let own = engine(c, 'nuci-mosquitto');
	let native = engine(c, 'mosquitto');
	let uci_mode = use_uci(c);
	let job = job_status(c, 'mosquitto');
	delete job.log;
	return {
		running: own.running,
		pid: own.pid,
		present: own.present,
		native_running: native.running,
		foreign: foreign(c),
		managed: lstat(c.root + HOME + '/native-boot') != null,
		boot: length(glob(c.root + '/etc/rc.d/S[0-9][0-9]nuci-mosquitto') ?? []) > 0,
		config_mode: uci_mode ? 'uci' : 'stock',
		config_file: own.config_file ?? (uci_mode ? GENERATED : STOCK_CONF),
		stock_conf_exists: lstat(c.root + STOCK_CONF)?.type == 'file',
		issues: uci_mode ? issues(c) : [],
		addresses: addresses(c),
		job,
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index([ 'start', 'stop', 'restart', 'enable', 'disable' ], action) < 0)
		return STATUS.INVALID_ARGUMENT;
	if (index([ 'start', 'restart' ], action) >= 0) {
		if (use_uci(ctx) && length(issues(ctx)) > 0)
			return STATUS.INVALID_ARGUMENT;
		if (foreign(ctx))
			return STATUS.INVALID_ARGUMENT;
	}
	return start(ctx, 'mosquitto', [ '/usr/libexec/nuci/mosquitto-controller', 'service', action ]);
}

export {
	HOME,
	GENERATED,
	STOCK_CONF,
	UCI_PATH,
	flag,
	words,
	uint_ok,
	token_ok,
	password_ok,
	path_ok,
	filename_ok,
	host_ok,
	address_ok,
	topic_ok,
	use_uci,
	issues,
	private_dir,
	private_write,
	secure,
	engine,
	foreign,
	addresses,
	status,
	service
};
