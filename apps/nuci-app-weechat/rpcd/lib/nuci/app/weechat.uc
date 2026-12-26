// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, chown, glob, lstat, mkdir, mkdtemp, readfile, rename, rmdir, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/weechat';
const DAEMON = '/usr/bin/weechat-headless';
const BASE_DIR = '/etc/weechat';
const TLS_DIR = '/etc/weechat/tls';
const DEFAULT_CERT = '/etc/weechat/tls/relay.pem';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function single_line(val) {
	return type(val) == 'string' && index(val, '\n') < 0 && index(val, '\r') < 0;
}

function valid_cert_path(path) {
	return single_line(path) &&
		!!match(path, /^\/etc\/weechat\/tls\/[a-zA-Z0-9._-]+\.pem$/s) &&
		index(path, '..') < 0;
}

function find_generator(c) {
	if (stat(`${c.root}/usr/bin/openssl`))
		return { kind: 'openssl', bin: '/usr/bin/openssl' };
	if (stat(`${c.root}/usr/sbin/px5g`))
		return { kind: 'px5g', bin: '/usr/sbin/px5g' };
	if (stat(`${c.root}/usr/bin/px5g`))
		return { kind: 'px5g', bin: '/usr/bin/px5g' };
	return null;
}

function inspect_cert(c, path) {
	let target = (type(path) == 'string' && length(trim(path)) > 0) ? trim(path) : DEFAULT_CERT;
	let gen = find_generator(c);
	if (!valid_cert_path(target))
		return { path: target, managed: false, exists: false, has_cert: false, has_key: false, has_generator: !!gen };

	let full = `${c.root}${target}`;
	let st = lstat(full);
	if (!st || st.type != 'file' || st.size == 0)
		return { path: target, managed: true, exists: false, has_cert: false, has_key: false, has_generator: !!gen };

	let content = readfile(full, 65536) ?? '';
	let has_cert = index(content, '-----BEGIN CERTIFICATE-----') >= 0;
	let has_key = !!match(content, /-----BEGIN ([A-Z0-9]+ )?PRIVATE KEY-----/s);
	return {
		path: target,
		managed: true,
		exists: true,
		has_cert,
		has_key,
		has_generator: !!gen
	};
}

// The page polls: ask the program for its version once per installed file.
let known = null;

function version_of(c) {
	let st = stat(`${c.root}${DAEMON}`);
	let id = `${c.root}:${st?.mtime}:${st?.size}`;
	if (known?.id != id) {
		let v = c.run([ DAEMON, '-v' ]);
		known = { id, version: type(v) == 'string' ? trim(v) : '' };
	}
	return known.version;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]weechat`) ?? []) > 0;
	let version = installed ? version_of(c) : '';
	let svc = c.ubus?.call('service', 'list', { name: 'weechat' })?.weechat;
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
	let cert = inspect_cert(c, DEFAULT_CERT);
	let job = job_status(c, 'weechat');
	delete job.log;

	return {
		installed,
		enabled,
		running,
		version,
		has_generator: cert.has_generator,
		cert,
		instances,
		job
	};
}

function cert_status(ctx, path) {
	let c = context(ctx);
	return inspect_cert(c, path);
}

function normalize_san(entry) {
	if (!single_line(entry))
		return null;
	let item = trim(entry);
	if (!length(item))
		return null;
	let kind = null;
	if (match(item, /^IP:/is)) {
		kind = 'IP';
		item = trim(substr(item, 3));
	} else if (match(item, /^DNS:/is)) {
		kind = 'DNS';
		item = trim(substr(item, 4));
	}
	let ip = (kind != 'DNS') ? iptoarr(item) : null;
	if (ip)
		return `IP:${arrtoip(ip)}`;
	if (kind == 'IP')
		return null;
	for (let label in split(item, '.'))
		if (length(label) > 63 || !match(label, /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$/s))
			return null;
	return `DNS:${item}`;
}

function generate_cert(ctx, cn_raw, san_raw, path_raw) {
	let c = context(ctx);
	let target = (type(path_raw) == 'string' && length(trim(path_raw)) > 0) ? trim(path_raw) : DEFAULT_CERT;
	if (!valid_cert_path(target))
		return STATUS.INVALID_ARGUMENT;

	let cn = (type(cn_raw) == 'string' && length(trim(cn_raw)) > 0) ? trim(cn_raw) : 'OpenWrt';
	if (!single_line(cn) || length(cn) > 128 || !match(cn, /^[a-zA-Z0-9.:_-]+$/s))
		return STATUS.INVALID_ARGUMENT;

	let sans = [];
	if (type(san_raw) == 'string' && length(trim(san_raw)) > 0) {
		for (let raw in split(san_raw, ',')) {
			let s = normalize_san(raw);
			if (!s)
				return STATUS.INVALID_ARGUMENT;
			push(sans, s);
		}
	}
	if (length(sans) == 0) {
		let fallback_san = normalize_san(cn);
		if (fallback_san)
			push(sans, fallback_san);
	}

	let gen = find_generator(c);
	if (!gen)
		return STATUS.NOT_FOUND;

	let base_full = `${c.root}${BASE_DIR}`;
	let tls_full = `${c.root}${TLS_DIR}`;
	let base_st = lstat(base_full);
	if (!base_st) {
		if (!mkdir(base_full, 0o755))
			return STATUS.UNKNOWN_ERROR;
		base_st = lstat(base_full);
	}
	if (!base_st || base_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;

	let tls_st = lstat(tls_full);
	if (!tls_st) {
		if (!mkdir(tls_full, 0o755))
			return STATUS.UNKNOWN_ERROR;
		tls_st = lstat(tls_full);
	}
	if (!tls_st || tls_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;

	let target_full = `${c.root}${target}`;
	let cur_st = lstat(target_full);
	if (cur_st && cur_st.type != 'file')
		return STATUS.PERMISSION_DENIED;

	let tmp_dir = mkdtemp('/tmp/nuci-weechat-cert-XXXXXX');
	if (!tmp_dir)
		return STATUS.UNKNOWN_ERROR;

	let key_file = `${tmp_dir}/key.pem`;
	let cert_file = `${tmp_dir}/cert.pem`;
	let subj = `/C=ZZ/ST=OpenWrt/L=Router/O=OpenWrt/CN=${cn}`;
	let cmd;
	if (gen.kind == 'openssl') {
		cmd = [
			gen.bin, 'req', '-x509', '-nodes', '-days', '397',
			'-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
			'-keyout', key_file, '-out', cert_file, '-subj', subj,
			'-addext', 'extendedKeyUsage=serverAuth'
		];
		if (length(sans) > 0)
			push(cmd, '-addext', `subjectAltName=${join(',', sans)}`);
	} else {
		cmd = [
			gen.bin, 'selfsigned', '-days', '397',
			'-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
			'-keyout', key_file, '-out', cert_file, '-subj', subj,
			'-addext', 'extendedKeyUsage=serverAuth'
		];
		// px5g takes one name per option and fails on a comma-separated list.
		for (let s in sans)
			push(cmd, '-addext', `subjectAltName=${s}`);
	}

	let rc = c.spawn(cmd);
	let key_pem = (rc == 0) ? readfile(key_file) : null;
	let cert_pem = (rc == 0) ? readfile(cert_file) : null;
	unlink(key_file);
	unlink(cert_file);
	rmdir(tmp_dir);

	if (!key_pem || !cert_pem)
		return STATUS.UNKNOWN_ERROR;

	let combined = key_pem;
	if (substr(combined, -1) != '\n')
		combined += '\n';
	combined += cert_pem;

	let tmp_target = `${target_full}.nuci.tmp.${time()}`;
	if (writefile(tmp_target, combined) === null)
		return STATUS.UNKNOWN_ERROR;
	chmod(tmp_target, 0o640);
	chown(tmp_target, 'root', 'weechat');
	if (!rename(tmp_target, target_full)) {
		unlink(tmp_target);
		return STATUS.UNKNOWN_ERROR;
	}

	return { ok: true, path: target, cert: inspect_cert(c, target) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'weechat', [ INIT, action ]);
}

export { status, cert_status, generate_cert, service };
