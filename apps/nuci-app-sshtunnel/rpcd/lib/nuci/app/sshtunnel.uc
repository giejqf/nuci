// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lsdir, lstat, mkdir, readfile, readlink, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/sshtunnel';
const SSH = '/usr/bin/ssh';
const SSH_DIR = '/root/.ssh';
const SSH_KEYGEN = '/usr/bin/ssh-keygen';
const DROPBEARKEY = '/usr/bin/dropbearkey';
const KEY_NAME_RE = /^[A-Za-z][A-Za-z0-9._-]{0,47}$/s;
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
		if (match(line, /^(ssh-|ecdsa-|sk-)/s))
			return line;
	}
	return '';
}

// The init script runs /usr/bin/ssh: OpenSSH, or Dropbear's client on a stock router.
function ssh_client(c) {
	if (!stat(`${c.root}${SSH}`) && !lstat(`${c.root}${SSH}`))
		return null;
	return match(readlink(`${c.root}${SSH}`) ?? '', /dropbear|dbclient/s) ? 'dropbear' : 'openssh';
}

// Neither client reads the other one's key files. Only the header is looked at.
function key_format(path) {
	return index(readfile(path, 64) ?? '', '-----BEGIN ') == 0 ? 'openssh' : 'dropbear';
}

function list_keys(c) {
	let dir = `${c.root}${SSH_DIR}`;
	if (lstat(dir)?.type != 'directory')
		return [];
	let files = {};
	for (let entry in lsdir(dir) ?? [])
		if (lstat(`${dir}/${entry}`)?.type == 'file')
			files[entry] = true;
	let names = {};
	for (let fn in keys(files)) {
		if (substr(fn, -4) == '.pub') {
			let base = substr(fn, 0, length(fn) - 4);
			if (files[base])
				names[base] = true;
		} else if (index(fn, 'id_') == 0) {
			names[fn] = true;
		}
	}
	let out = [];
	for (let name in slice(sort(keys(names)), 0, MAX_KEYS)) {
		let path = `${SSH_DIR}/${name}`;
		let format = key_format(`${dir}/${name}`);
		let pub = '';
		if (files[`${name}.pub`])
			pub = extract_ssh_pub(readfile(`${dir}/${name}.pub`, 8192));
		else if (format == 'dropbear')
			pub = extract_ssh_pub(c.run([ DROPBEARKEY, '-y', '-f', path ]));
		else
			// An empty passphrase, so that a protected key fails instead of asking.
			pub = extract_ssh_pub(c.run([ SSH_KEYGEN, '-y', '-P', '', '-f', path ]));
		push(out, { name, path, format, public_key: pub });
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

// The tool that writes keys the installed client can read.
function key_tool(c, client) {
	let tool = client == 'openssh' ? SSH_KEYGEN : DROPBEARKEY;
	return client && stat(`${c.root}${tool}`) ? tool : null;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!stat(`${c.root}${INIT}`);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]sshtunnel`) ?? []) > 0;
	let client = ssh_client(c);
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
		client,
		can_generate: !!key_tool(c, client),
		keys: list_keys(c),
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
	let path = `${SSH_DIR}/${name}`;
	let failed = (error) => ({ ok: false, name, path, public_key: '', error });
	if (lstat(`${c.root}${path}`) || lstat(`${c.root}${path}.pub`))
		return failed('exists');

	let tool = key_tool(c, ssh_client(c));
	if (!tool)
		return failed('no_tool');

	let pub = '';
	if (tool == SSH_KEYGEN) {
		if (c.spawn([ SSH_KEYGEN, '-t', 'ed25519', '-q', '-N', '', '-f', path ]) == 0)
			pub = extract_ssh_pub(readfile(`${c.root}${path}.pub`, 8192));
	} else {
		pub = extract_ssh_pub(c.run([ DROPBEARKEY, '-t', 'ed25519', '-f', path ]));
	}
	return pub != '' ? { ok: true, name, path, public_key: pub } : failed('failed');
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'sshtunnel', [ INIT, action ]);
}

export { status, generate_key, service, normalize_key_name };
