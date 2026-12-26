// SPDX-License-Identifier: Apache-2.0
'use strict';

import { access, glob, lstat, readfile, stat, unlink } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/rustdesk-server';
const BIN_HBBS = '/usr/bin/hbbs';
const BIN_HBBR = '/usr/bin/hbbr';
const KEY_DIR = '/etc/rustdesk';
const KEY_PRIV = '/etc/rustdesk/id_ed25519';
const KEY_PUB = '/etc/rustdesk/id_ed25519.pub';
const MAX_KEY_BYTES = 512;
const MAX_LOG_BYTES = 32768;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function first_line(raw) {
	if (type(raw) != 'string')
		return null;
	let s = trim(raw);
	if (length(s) == 0)
		return null;
	let nl = index(s, '\n');
	return nl >= 0 ? trim(substr(s, 0, nl)) : s;
}

function read_pubkey(root) {
	let full = `${root}${KEY_PUB}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return { exists: false, public_key: null, path: KEY_PUB };
	let raw = readfile(full, MAX_KEY_BYTES);
	let key = first_line(raw);
	return {
		exists: key != null,
		public_key: key,
		path: KEY_PUB
	};
}

// The page polls the status: ask a program for its version once, not every time.
let versions = {};

function binary_version(c, path) {
	let full = `${c.root}${path}`;
	let st = stat(full);
	if (st?.type != 'file' || !access(full, 'x'))
		return { exists: false, version: null };
	let id = `${st.inode}:${st.mtime}:${st.size}`;
	if (versions[full]?.id != id) {
		let text = first_line(c.run([ path, '--version' ]));
		versions[full] = { id, text: text == null ? null : substr(text, 0, 64) };
	}
	return { exists: true, version: versions[full].text };
}

function status(ctx) {
	let c = context(ctx);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]rustdesk-server`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'rustdesk-server' })?.['rustdesk-server'];
	let instances = svc?.instances ?? {};
	let hbbs_inst = instances?.hbbs;
	let hbbr_inst = instances?.hbbr;
	let hbbs_bin = binary_version(c, BIN_HBBS);
	let hbbr_bin = binary_version(c, BIN_HBBR);
	let job = job_status(c, 'rustdesk-server');
	delete job.log;
	return {
		enabled,
		hbbs: {
			exists: hbbs_bin.exists,
			running: !!hbbs_inst?.running,
			pid: hbbs_inst?.running && type(hbbs_inst.pid) == 'int' ? hbbs_inst.pid : null,
			version: hbbs_bin.version
		},
		hbbr: {
			exists: hbbr_bin.exists,
			running: !!hbbr_inst?.running,
			pid: hbbr_inst?.running && type(hbbr_inst.pid) == 'int' ? hbbr_inst.pid : null,
			version: hbbr_bin.version
		},
		key: read_pubkey(c.root),
		job
	};
}

function log(ctx) {
	let c = context(ctx);
	let out = c.run([ '/sbin/logread', '-e', 'hbb', '-l', '200' ]);
	if (type(out) != 'string')
		out = '';
	let truncated = length(out) > MAX_LOG_BYTES;
	let text = truncated ? substr(out, length(out) - MAX_LOG_BYTES) : out;
	return { text, truncated };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'rustdesk-server', [ INIT, action ]);
}

function safe_unlink_regular(path) {
	let st = lstat(path);
	if (!st)
		return true;
	if (st.type != 'file')
		return false;
	return !!unlink(path);
}

function regenerate_key(ctx) {
	let c = context(ctx);
	if (job_status(c, 'rustdesk-server').running)
		return STATUS.PERMISSION_DENIED;
	let dir_st = lstat(`${c.root}${KEY_DIR}`);
	if (dir_st && dir_st.type != 'directory')
		return STATUS.PERMISSION_DENIED;
	c.run([ INIT, 'stop' ]);
	let ok_priv = safe_unlink_regular(`${c.root}${KEY_PRIV}`);
	let ok_pub = safe_unlink_regular(`${c.root}${KEY_PUB}`);
	if (!ok_priv || !ok_pub)
		return STATUS.PERMISSION_DENIED;
	// hbbs makes a new pair when it starts.
	return start(c, 'rustdesk-server', [ INIT, 'start' ]);
}

export { status, log, service, regenerate_key };
