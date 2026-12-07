// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lsdir, lstat, mkdir, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/sshtunnel';
const SSH_DIR = '/root/.ssh';
const SSH_KEYGEN = '/usr/bin/ssh-keygen';
const DROPBEARKEY = '/usr/bin/dropbearkey';
const KEY_NAME_RE = /^[A-Za-z][A-Za-z0-9._-]{0,47}$/;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const MAX_KNOWN_HOSTS = 256;
const MAX_KEYS = 32;

function normalize_key_name(raw) {
	if (type(raw) != 'string')
		return null;
	let name = trim(raw);
	if (!match(name, KEY_NAME_RE) || index(name, '..') >= 0)
		return null;
	if (index(name, 'id_') != 0)
		name = 'id_' + name;
	if (length(name) > 51)
		return null;
	return name;
}

function extract_ssh_pub(text) {
	if (type(text) != 'string')
		return '';
	for (let raw_line in split(text, '\n')) {
		let line = trim(raw_line);
		if (match(line, /^(ssh-|ecdsa-|sk-)/))
			return line;
	}
	return '';
}

function list_keys(c, has_dropbearkey) {
	let dir = `${c.root}${SSH_DIR}`;
	let dir_st = lstat(dir);
	if (!dir_st || dir_st.type != 'directory')
		return [];
	let files = {};
	for (let entry in lsdir(dir) ?? []) {
		let st = lstat(`${dir}/${entry}`);
		if (st && st.type == 'file')
			files[entry] = true;
	}
	let names = {};
	for (let fn in keys(files)) {
		if (substr(fn, -4) == '.pub') {
			let base = substr(fn, 0, length(fn) - 4);
			if (files[base])
				names[base] = true;
		} else if (index(fn, 'id_') == 0 && substr(fn, -4) != '.pub') {
			names[fn] = true;
		}
	}
	let out = [];
	for (let name in sort(keys(names))) {
		if (length(out) >= MAX_KEYS)
			break;
		let pub = '';
		let pub_path = `${dir}/${name}.pub`;
		let pub_st = lstat(pub_path);
		if (pub_st && pub_st.type == 'file') {
			pub = extract_ssh_pub(readfile(pub_path, 8192));
		} else if (has_dropbearkey) {
			pub = extract_ssh_pub(c.run([ DROPBEARKEY, '-y', '-f', `${SSH_DIR}/${name}` ]));
		}
		push(out, {
			name,
			path: `${SSH_DIR}/${name}`,
			public_key: pub
		});
	}
	return out;
}

function read_known_hosts(c) {
	let full = `${c.root}${SSH_DIR}/known_hosts`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return [];
	let raw = readfile(full, 131072);
	if (type(raw) != 'string')
		return [];
	let out = [];
	for (let raw_line in split(raw, '\n')) {
		let line = trim(raw_line);
		if (line == '' || substr(line, 0, 1) == '#')
			continue;
		let sp = index(line, ' ');
		if (sp <= 0)
			continue;
		push(out, {
			host: substr(line, 0, sp),
			key: trim(substr(line, sp + 1))
		});
		if (length(out) >= MAX_KNOWN_HOSTS)
			break;
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!stat(`${c.root}${INIT}`);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]sshtunnel`) ?? []) > 0;
	let has_ssh_keygen = !!stat(`${c.root}${SSH_KEYGEN}`);
	let has_dropbearkey = !!stat(`${c.root}${DROPBEARKEY}`);
	let svc = c.ubus?.call('service', 'list', { name: 'sshtunnel' })?.sshtunnel;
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
	let job = job_status(c, 'sshtunnel');
	delete job.log;

	return {
		installed,
		enabled,
		running,
		instances,
		has_ssh_keygen,
		has_dropbearkey,
		keys: list_keys(c, has_dropbearkey),
		known_hosts: read_known_hosts(c),
		job
	};
}

function generate_key(ctx, raw_name) {
	let name = normalize_key_name(raw_name);
	if (!name)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let dir = `${c.root}${SSH_DIR}`;
	let dir_st = lstat(dir);
	if (!dir_st) {
		mkdir(dir, 0o700);
	} else if (dir_st.type != 'directory') {
		return STATUS.PERMISSION_DENIED;
	}
	let priv_path = `${dir}/${name}`;
	let pub_path = `${dir}/${name}.pub`;
	if (lstat(priv_path) || lstat(pub_path))
		return { ok: false, name, path: `${SSH_DIR}/${name}`, public_key: '', error: 'A key with that name already exists' };

	let has_ssh_keygen = !!stat(`${c.root}${SSH_KEYGEN}`);
	let has_dropbearkey = !!stat(`${c.root}${DROPBEARKEY}`);
	let target_file = c.root == '' ? `${SSH_DIR}/${name}` : priv_path;
	let code = -1;
	let pub = '';

	if (has_ssh_keygen) {
		code = c.spawn([ SSH_KEYGEN, '-t', 'ed25519', '-q', '-N', '', '-f', target_file ]);
		if (code == 0)
			pub = extract_ssh_pub(readfile(pub_path, 8192));
	} else if (has_dropbearkey) {
		let out = c.run([ DROPBEARKEY, '-t', 'ed25519', '-f', target_file ]);
		if (type(out) == 'string') {
			pub = extract_ssh_pub(out);
			code = pub != '' ? 0 : 1;
		}
	} else {
		return { ok: false, name, path: `${SSH_DIR}/${name}`, public_key: '', error: 'Neither ssh-keygen nor dropbearkey is installed' };
	}

	if (code != 0)
		return { ok: false, name, path: `${SSH_DIR}/${name}`, public_key: '', error: 'Key generation failed' };

	return {
		ok: true,
		name,
		path: `${SSH_DIR}/${name}`,
		public_key: pub
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'sshtunnel', [ INIT, action ]);
}

export { status, generate_key, service, normalize_key_name };
