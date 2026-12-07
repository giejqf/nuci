// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, glob, mkdtemp, popen, readfile, rmdir, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/radicale3';
const DAEMON = '/usr/bin/radicale3';
const RAD3_ENC = '/usr/libexec/rpcd/rad3-enc';
const APK_DB = '/lib/apk/db/installed';
const CUSTOM_CONFIG = '/etc/radicale3/config';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const HASH_METHODS = [ 'plain', 'md5', 'sha256', 'sha512', 'bcrypt', 'argon2' ];
const MAX_PASSWORD_LEN = 1024;
const INTERESTING_PKGS = [ 'python3-openssl', 'python3-libpass', 'python3-bcrypt', 'python3-argon2-cffi' ];

function shell_quote(s) {
	return "'" + replace(s, /'/g, "'\\''") + "'";
}

function installed_versions(root) {
	let out = {};
	let raw = readfile(`${root}${APK_DB}`);
	if (type(raw) != 'string')
		return out;
	let cur = null;
	for (let line in split(raw, '\n')) {
		if (length(line) == 0) {
			cur = null;
		} else if (substr(line, 0, 2) == 'P:') {
			let name = substr(line, 2);
			cur = index(INTERESTING_PKGS, name) >= 0 ? name : null;
		} else if (cur && substr(line, 0, 2) == 'V:') {
			out[cur] = substr(line, 2);
			cur = null;
		}
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let svc = c.ubus?.call('service', 'list', { name: 'radicale3' })?.radicale3;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let pkgs = installed_versions(c.root);
	let has_ssl = !!pkgs['python3-openssl'];
	let has_libpass = !!pkgs['python3-libpass'];
	let bcrypt_ver = pkgs['python3-bcrypt'];
	let has_bcrypt = !!bcrypt_ver && (has_libpass || substr(bcrypt_ver, 0, 1) != '5');
	let has_argon2 = !!pkgs['python3-argon2-cffi'];
	let job = job_status(c, 'radicale3');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]radicale3`) ?? []) > 0,
		running,
		pid,
		custom_config: !!stat(`${c.root}${CUSTOM_CONFIG}`),
		capabilities: {
			ssl: has_ssl,
			libpass: has_libpass,
			bcrypt: has_bcrypt,
			argon2: has_argon2
		},
		job
	};
}

function encrypt(ctx, method, password) {
	if (type(method) != 'string' || index(HASH_METHODS, method) < 0)
		return STATUS.INVALID_ARGUMENT;
	if (type(password) != 'string' || length(password) == 0 || length(password) > MAX_PASSWORD_LEN)
		return STATUS.INVALID_ARGUMENT;
	if (index(password, '\0') >= 0 || index(password, '\n') >= 0 || index(password, '\r') >= 0)
		return STATUS.INVALID_ARGUMENT;
	let res = null;
	if (type(ctx?.encrypt) == 'function') {
		res = ctx.encrypt(method, password);
	} else {
		let dir = mkdtemp('/tmp/nuci-rad3-XXXXXX');
		if (!dir)
			return STATUS.UNKNOWN_ERROR;
		let out = `${dir}/out.json`;
		try {
			writefile(out, '');
			chmod(out, 0o600);
			let p = popen(`${shell_quote(RAD3_ENC)} call encrypt > ${shell_quote(out)} 2>/dev/null`, 'w');
			if (p) {
				p.write(sprintf('%J\n', { type: method, plainpass: password }));
				let rc = p.close();
				if (rc == 0) {
					let raw = readfile(out, 4096);
					if (type(raw) == 'string' && length(trim(raw)) > 0)
						res = json(raw);
				}
			}
		} catch (e) {
			res = null;
		}
		unlink(out);
		rmdir(dir);
	}
	if (type(res?.encrypted_password) != 'string' || length(res.encrypted_password) == 0)
		return STATUS.UNKNOWN_ERROR;
	return {
		method,
		encrypted_password: res.encrypted_password
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'radicale3', [ INIT, action ]);
}

export { status, encrypt, service };
