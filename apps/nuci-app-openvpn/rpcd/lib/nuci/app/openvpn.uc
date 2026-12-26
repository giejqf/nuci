// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-openvpn: state of the OpenVPN instances (procd, syslog, status
// files), service actions as a detached job, and the files in /etc/openvpn.
//
// Security (INTEGRATION.md): file names are matched against a fixed pattern
// and never contain a directory part; only regular files are touched, never
// followed through a symlink; inline secrets of a configuration (private
// keys, tls-auth/tls-crypt keys, passwords) are replaced by a marker when
// the file is read and restored from the old file when it is written back;
// credential files can be written and deleted, never read.

'use strict';

import { glob, lsdir, lstat, stat, readfile, writefile, rename, chmod, unlink, mkdir } from 'fs';
import { context, lines } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'openvpn';
const INIT = '/etc/init.d/openvpn';
const BIN = '/usr/sbin/openvpn';
const DIR = '/etc/openvpn';
const MAX_FILE = 49152;
const LOG_SCAN = 1500;
const LOG_LINES = 80;
const MAX_CLIENTS = 100;

const INSTANCE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/s;
const FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(ovpn|conf|crt|cer|pem|key|crl|dh|auth|pass)$/s;
const CONFIG_RE = /\.(ovpn|conf)$/s;
const SECRET_TAGS = [ 'key', 'tls-auth', 'tls-crypt', 'tls-crypt-v2', 'secret', 'pkcs12', 'auth-user-pass', 'http-proxy-user-pass' ];
const HIDDEN = '# nuci: contents hidden, kept as is';
const GENKEY_KINDS = [ 'tls-crypt', 'secret' ];

// uci options holding a file the instance needs (value: first word is the path)
const FILE_OPTIONS = [ 'ca', 'cert', 'key', 'dh', 'tls_auth', 'tls_crypt', 'tls_crypt_v2', 'secret', 'pkcs12', 'crl_verify', 'auth_user_pass', 'extra_certs', 'config' ];

const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ],
};

function is_true(v) {
	return v == '1' || v == 'true' || v == 'yes' || v == 'on' || v == 'enabled';
}

function first_word(v) {
	if (type(v) == 'array')
		v = v[0];

	if (type(v) != 'string')
		return null;

	return split(trim(v), /[[:space:]]+/s)[0];
}

// ---- log ------------------------------------------------------------------

// logread: "Tue Oct 27 00:47:27 2026 daemon.notice openvpn(cli)[6095]: text"
const LOG_RE = /^([A-Za-z]{3} +[A-Za-z]{3} +[0-9]+ [0-9:]{8} [0-9]{4}) [a-z0-9.]+ openvpn\(([^)]+)\)\[([0-9]+)\]: (.*)$/s;

function parse_log(text) {
	let out = [];

	for (let l in lines(text)) {
		let m = match(l, LOG_RE);

		if (m)
			push(out, { time: m[1], name: m[2], pid: +m[3], text: m[4] });
	}

	return out;
}

function read_log(c) {
	return parse_log(c.run([ '/sbin/logread', '-l', `${LOG_SCAN}`, '-e', 'openvpn[(]' ]));
}

// What the log says about one process: up (initialisation completed since
// the last restart; null when no line tells), the tunnel device and address,
// and the last error.
function digest(entries) {
	let r = { up: null, device: null, address: null, error: null };

	for (let e in entries) {
		let m;

		if (match(e.text, /^Initialization Sequence Completed/s)) {
			r.up = true;
			r.error = null;
		}
		else if (match(e.text, /^(OpenVPN [0-9]|Restart pause)/s) || match(e.text, /^(SIGUSR1|SIGHUP|SIGTERM|SIGINT)\[/s)) {
			r.up = false;
		}
		else if ((m = match(e.text, /^(TUN\/TAP|DCO) device (\S+) opened/s)))
			r.device = m[2];
		else if ((m = match(e.text, /^net_addr_v([46])_add: (\S+) dev (\S+)/s))) {
			// the IPv4 address when the tunnel has both
			if (m[1] == '4' || r.address == null)
				r.address = m[2];

			r.device = m[3];
		}
		else if (match(e.text, /^Exiting due to fatal error/s)) {
			// the line before it says why
			r.error ??= e.text;
			r.up = false;
		}
		else if (match(e.text, /^(Options error|Cannot |RESOLVE: Cannot|AUTH_FAILED|TLS Error|TLS handshake failed|.*ERROR:)/s)) {
			r.error = (length(e.text) > 200) ? substr(e.text, 0, 200) : e.text;
			r.up = false;
		}
	}

	return r;
}

function instance_log(ctx, name) {
	let c = context(ctx);

	if (type(name) != 'string' || !match(name, INSTANCE_RE))
		return STATUS.INVALID_ARGUMENT;

	let out = [];

	for (let e in read_log(c))
		if (e.name == name)
			push(out, { time: e.time, text: e.text });

	return { lines: slice(out, -LOG_LINES) };
}

// ---- status file ------------------------------------------------------------

function status_path(c, name) {
	let p = first_word(c.uci?.get('openvpn', name, 'status'));

	if (type(p) != 'string' || !match(p, /^\/(var\/run|tmp|var\/log)\/[A-Za-z0-9_.\/-]+$/s) || index(p, '..') >= 0)
		p = `/var/run/openvpn.${name}.status`;

	return p;
}

// OpenVPN 2.7 writes the socket kind before the address: "udp4:192.0.2.7:1194".
function peer_address(v) {
	return replace(v ?? '', /^(udp|tcp)[46]?(-server)?:/s, '');
}

// status-version 1 (default): a "Common Name,Real Address,Bytes Received,
// Bytes Sent,Connected Since" table and a routing table with the tunnel
// addresses; versions 2 and 3: CLIENT_LIST rows.
function parse_clients(text) {
	let out = [], by_peer = {};
	let table = null;

	for (let l in lines(text)) {
		l = replace(l, /\r$/s, '');

		let f;

		if (substr(l, 0, 12) == 'CLIENT_LIST,' || substr(l, 0, 12) == 'CLIENT_LIST\t') {
			f = split(l, (substr(l, 11, 1) == ',') ? ',' : '\t');

			if (f[1] == 'Common Name')
				continue;

			push(out, {
				name: f[1] ?? '', address: peer_address(f[2]), virtual_address: (f[3] != '') ? f[3] : null,
				rx: +(f[5] ?? 0), tx: +(f[6] ?? 0), since: f[7] ?? '',
			});
			continue;
		}

		if (substr(l, 0, 12) == 'Common Name,' || substr(l, 0, 16) == 'Virtual Address,') {
			table = substr(l, 0, 6);
			continue;
		}

		if (index(l, ',') < 0)
			table = null;

		if (!table)
			continue;

		f = split(l, ',');

		if (table == 'Common' && length(f) >= 5) {
			by_peer[f[1]] = { name: f[0], address: peer_address(f[1]), virtual_address: null, rx: +f[2], tx: +f[3], since: f[4] };
			push(out, by_peer[f[1]]);
		}
		else if (table == 'Virtua' && by_peer[f[2]])
			by_peer[f[2]].virtual_address ??= f[0];
	}

	return slice(out, 0, MAX_CLIENTS);
}

// ---- state ------------------------------------------------------------------

function exists(c, path) {
	return stat(c.root + path) != null;
}

function missing_files(c, name) {
	let out = [];

	for (let o in FILE_OPTIONS) {
		let p = first_word(c.uci?.get('openvpn', name, o));

		if (type(p) != 'string' || substr(p, 0, 1) != '/' || p == 'none')
			continue;

		if (!exists(c, p))
			push(out, o);
	}

	return out;
}

// The log is a small ring buffer, so the lines of a tunnel that came up long
// ago are gone. The kernel still knows its device and address.
function kernel_state(c, name, pid) {
	let device = null;

	// a tun/tap file descriptor names its device; the data channel in the
	// kernel (DCO) has none, so there the configured name has to do
	for (let f in glob(`${c.root}/proc/${pid}/fdinfo/*`) ?? []) {
		let m = match(readfile(f, 1024) ?? '', /iff:[ \t]*([A-Za-z0-9_.-]+)/s);

		if (m)
			device = m[1];
	}

	if (!device) {
		let dev = first_word(c.uci?.get('openvpn', name, 'dev'));

		if (type(dev) == 'string' && length(dev) <= 15 && match(dev, /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s) &&
		    exists(c, `/sys/class/net/${dev}`))
			device = dev;
	}

	if (!device)
		return { device: null, address: null };

	let address = null, v6 = null;

	for (let l in lines(c.run([ '/sbin/ip', '-o', 'addr', 'show', 'dev', device ]) ?? '')) {
		let m = match(l, / inet(6?) ([0-9a-f:.]+\/[0-9]+) .*scope global/s);

		if (m && m[1] == '')
			address ??= m[2];
		else if (m)
			v6 ??= m[2];
	}

	return { device, address: address ?? v6 };
}

function status(ctx) {
	let c = context(ctx);

	let svc = c.ubus?.call('service', 'list', { name: NAME })?.[NAME];
	let procd = {};

	for (let n, inst in svc?.instances ?? {})
		procd[n] = inst;

	let entries = read_log(c);
	let by_name = {};

	for (let e in entries) {
		by_name[e.name] ??= [];
		push(by_name[e.name], e);
	}

	let known = {};
	let out = [];

	function describe(name, is_uci) {
		let inst = procd[name];
		let running = inst?.running == true;
		let pid = running ? inst.pid : null;
		let own = by_name[name] ?? [];

		// the running process; a stopped instance is explained by its recent runs
		let logged = running ? filter(own, e => e.pid == pid) : own;
		let d = digest(logged);

		if (running && (d.up == null || (d.up && !d.address))) {
			let k = kernel_state(c, name, pid);

			d.device ??= k.device;
			d.address ??= k.address;

			if (k.address)
				d.up = true;
		}

		let enabled = false;

		if (is_uci) {
			enabled = is_true(c.uci?.get('openvpn', name, 'enabled')) || is_true(c.uci?.get('openvpn', name, 'enable'));
		}

		let r = {
			name,
			uci: is_uci,
			enabled: is_uci ? enabled : true,
			running,
			pid,
			state: running ? (d.up ? 'up' : ((d.up == false || length(logged)) ? 'starting' : 'running')) : 'stopped',
			device: running ? d.device : null,
			address: running ? d.address : null,
			error: d.up ? null : d.error,
			clients: [],
			missing: is_uci ? missing_files(c, name) : [],
		};

		if (running) {
			let text = readfile(c.root + status_path(c, name), 262144);

			if (text != null)
				r.clients = parse_clients(text);
		}

		return r;
	}

	c.uci?.foreach('openvpn', 'openvpn', s => {
		known[s['.name']] = true;
		push(out, describe(s['.name'], true));
	});

	// /etc/openvpn/*.conf files run by the init script without a uci section
	let files = {};

	for (let f in lsdir(c.root + DIR) ?? []) {
		let m = match(f, /^(.+)\.conf$/s);

		if (m && match(f, FILE_RE))
			files[m[1]] = true;
	}

	for (let n in sort(keys({ ...files, ...procd })))
		if (!known[n])
			push(out, describe(n, false));

	return {
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${NAME}`) ?? []) > 0,
		running: length(filter(out, i => i.running)) > 0,
		autostart: c.uci?.get('openvpn', 'globals', 'autostart') != '0',
		instances: out,
		job: job_status(c, NAME),
	};
}

function known_instance(c, name) {
	if (type(name) != 'string' || !match(name, INSTANCE_RE))
		return false;

	if (c.uci?.get('openvpn', name) == 'openvpn')
		return true;

	let st = lstat(`${c.root}${DIR}/${name}.conf`);

	return st != null && st.type == 'file';
}

function service(ctx, action, name) {
	ctx = context(ctx);

	let argv = ACTIONS[action];

	if (type(action) != 'string' || !argv)
		return STATUS.INVALID_ARGUMENT;

	if (name != null && name != '') {
		if (!(action in [ 'start', 'stop', 'restart' ]) || !known_instance(ctx, name))
			return STATUS.INVALID_ARGUMENT;

		argv = [ ...argv, name ];
	}

	return start(ctx, NAME, argv);
}

// ---- files in /etc/openvpn ----------------------------------------------------

function valid_file(name) {
	return type(name) == 'string' && match(name, FILE_RE) != null && index(name, '..') < 0;
}

function is_config(name) {
	return match(name, CONFIG_RE) != null;
}

// The line that ends an inline <tag> block.
const closing = (tag) => regexp(`^[[:space:]]*</${tag}>[[:space:]]*$`, 's');

// The bodies of the inline blocks that hold secrets, by tag (in file order).
function secret_bodies(text) {
	let out = {};
	let tag = null, body = null;

	for (let l in split(text, '\n')) {
		if (tag) {
			if (match(l, closing(tag))) {
				(out[tag] ??= []);
				push(out[tag], body);
				tag = null;
			}
			else
				push(body, l);

			continue;
		}

		let m = match(l, /^[[:space:]]*<([A-Za-z0-9-]+)>[[:space:]]*$/s);

		if (m && (m[1] in SECRET_TAGS)) {
			tag = m[1];
			body = [];
		}
	}

	return out;
}

function has_secrets(text) {
	return length(secret_bodies(text)) > 0;
}

// The text with the content of every secret block replaced by HIDDEN.
function mask(text) {
	let out = [];
	let tag = null;

	for (let l in split(text, '\n')) {
		if (tag) {
			if (match(l, closing(tag))) {
				push(out, HIDDEN, l);
				tag = null;
			}

			continue;
		}

		push(out, l);

		let m = match(l, /^[[:space:]]*<([A-Za-z0-9-]+)>[[:space:]]*$/s);

		if (m && (m[1] in SECRET_TAGS))
			tag = m[1];
	}

	// a block that never closes is hidden to the end of the file
	if (tag)
		push(out, HIDDEN);

	return join('\n', out);
}

// Put the hidden secret blocks of `old` back into `text`; null when a marker
// has nothing to restore (or its block does not close).
function unmask(text, old) {
	let bodies = secret_bodies(old ?? '');
	let seen = {};
	let out = [];
	let src = split(text, '\n');

	for (let i = 0; i < length(src); i++) {
		let l = src[i];

		push(out, l);

		let m = match(l, /^[[:space:]]*<([A-Za-z0-9-]+)>[[:space:]]*$/s);

		if (!m || !(m[1] in SECRET_TAGS))
			continue;

		let tag = m[1];
		let close = closing(tag);
		let j = i + 1;

		while (j < length(src) && !match(src[j], close))
			j++;

		let hidden = (j - i == 2) && trim(src[i + 1]) == HIDDEN;

		if (j >= length(src)) {
			// the block never closes: a marker in it has nothing to restore
			if (hidden)
				return null;

			continue;
		}

		if (hidden) {
			let n = seen[tag] ?? 0;
			let body = bodies[tag]?.[n];

			if (body == null)
				return null;

			seen[tag] = n + 1;
			push(out, ...body);
		}
		else {
			seen[tag] = (seen[tag] ?? 0) + 1;
			push(out, ...slice(src, i + 1, j));
		}

		push(out, src[j]);
		i = j;
	}

	return join('\n', out);
}

function entry(c, f) {
	let st = lstat(`${c.root}${DIR}/${f}`);

	if (st == null || st.type != 'file')
		return null;

	let e = { name: f, size: st.size, mtime: st.mtime, kind: is_config(f) ? 'config' : 'credential' };

	if (e.kind == 'config' && st.size <= MAX_FILE * 4)
		e.secrets = has_secrets(readfile(`${c.root}${DIR}/${f}`) ?? '');

	return e;
}

function files(ctx) {
	let c = context(ctx);
	let out = [];

	for (let f in sort(lsdir(c.root + DIR) ?? [])) {
		if (!valid_file(f))
			continue;

		let e = entry(c, f);

		if (e)
			push(out, e);
	}

	return { files: out };
}

// A configuration with its secrets hidden. Credential files are never read.
function file_read(ctx, name) {
	let c = context(ctx);

	if (!valid_file(name) || !is_config(name))
		return STATUS.INVALID_ARGUMENT;

	let st = lstat(`${c.root}${DIR}/${name}`);

	if (st == null || st.type != 'file')
		return STATUS.NOT_FOUND;

	if (st.size > MAX_FILE * 4)
		return STATUS.NOT_SUPPORTED;

	let text = readfile(`${c.root}${DIR}/${name}`);

	if (text == null)
		return STATUS.NOT_FOUND;

	return { name, content: mask(text), secrets: has_secrets(text), size: st.size };
}

function write_atomic(c, name, text) {
	if (lstat(c.root + DIR) == null)
		mkdir(c.root + DIR, 0755);

	let path = `${c.root}${DIR}/${name}`;
	let tmp = `${path}.nuci-new`;

	if (writefile(tmp, text) == null)
		return false;

	if (!chmod(tmp, 0600) || !rename(tmp, path)) {
		unlink(tmp);

		return false;
	}

	return true;
}

// Create or replace a file. Configurations may contain HIDDEN markers for
// the secrets of the file they replace.
function file_write(ctx, name, content) {
	let c = context(ctx);

	if (!valid_file(name) || type(content) != 'string' || length(content) > MAX_FILE || index(content, '\u0000') >= 0)
		return STATUS.INVALID_ARGUMENT;

	let st = lstat(`${c.root}${DIR}/${name}`);

	if (st != null && st.type != 'file')
		return STATUS.INVALID_ARGUMENT;

	content = replace(content, /\r\n/gs, '\n');

	if (is_config(name)) {
		content = unmask(content, (st != null) ? readfile(`${c.root}${DIR}/${name}`) : null);

		if (content == null)
			return STATUS.INVALID_ARGUMENT;
	}

	if (trim(content) == '')
		return STATUS.INVALID_ARGUMENT;

	if (substr(content, -1) != '\n')
		content += '\n';

	if (!write_atomic(c, name, content))
		return STATUS.UNKNOWN_ERROR;

	return entry(c, name);
}

function file_delete(ctx, name) {
	let c = context(ctx);

	if (!valid_file(name))
		return STATUS.INVALID_ARGUMENT;

	let st = lstat(`${c.root}${DIR}/${name}`);

	if (st == null || st.type != 'file')
		return STATUS.NOT_FOUND;

	return unlink(`${c.root}${DIR}/${name}`) ? { name } : STATUS.UNKNOWN_ERROR;
}

// A new static key (tls-crypt or secret) in a .key file that does not exist.
function genkey(ctx, name, kind) {
	let c = context(ctx);

	if (!valid_file(name) || !match(name, /\.key$/s) || !(kind in GENKEY_KINDS))
		return STATUS.INVALID_ARGUMENT;

	let path = `${c.root}${DIR}/${name}`;

	if (lstat(path) != null)
		return STATUS.INVALID_ARGUMENT;

	if (lstat(c.root + DIR) == null)
		mkdir(c.root + DIR, 0755);

	let tmp = `${path}.nuci-new`;

	unlink(tmp);

	if (c.spawn([ BIN, '--genkey', kind, tmp ]) != 0 || !chmod(tmp, 0600) || !rename(tmp, path)) {
		unlink(tmp);

		return STATUS.UNKNOWN_ERROR;
	}

	return entry(c, name);
}

export {
	parse_log, digest, parse_clients, mask, unmask, valid_file, status_path,
	status, instance_log, service, files, file_read, file_write, file_delete, genkey,
	HIDDEN
};
