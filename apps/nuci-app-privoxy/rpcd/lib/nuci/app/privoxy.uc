// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, open, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/privoxy';
const DAEMON = '/usr/sbin/privoxy';
const PIDFILE = '/var/run/privoxy.pid';
const MAX_LOG_BYTES = 65536;
const MAX_LOG_LINES = 200;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function running_pid(c) {
	let raw = readfile(`${c.root}${PIDFILE}`, 64);
	if (type(raw) != 'string')
		return null;
	let s = trim(raw);
	if (!match(s, /^[0-9]+$/s))
		return null;
	let pid = int(s);
	if (pid <= 1)
		return null;
	let cmd = readfile(`${c.root}/proc/${pid}/cmdline`, 512);
	if (type(cmd) != 'string' || index(cmd, 'privoxy') < 0)
		return null;
	return pid;
}

function log_path(c) {
	let dir = '/var/log';
	let file = 'privoxy.log';
	try {
		let d = c.uci?.get('privoxy', 'privoxy', 'logdir');
		let f = c.uci?.get('privoxy', 'privoxy', 'logfile');
		if (type(d) == 'string' && length(d) > 0)
			dir = d;
		if (type(f) == 'string' && length(f) > 0)
			file = f;
	} catch (e) {
		// Fall back to defaults.
	}
	// Whoever may write the settings must not read any file with this.
	if (!match(dir, /^\/(var\/log|tmp|mnt)(\/[A-Za-z0-9_+-][A-Za-z0-9._+-]*)*$/s))
		return null;
	if (!match(file, /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/s))
		return null;
	return `${dir}/${file}`;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let pid = running_pid(c);
	let job = job_status(c, 'privoxy');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]privoxy`) ?? []) > 0,
		running: pid != null,
		pid,
		log_file: log_path(c),
		job
	};
}

function log(ctx) {
	let c = context(ctx);
	let rel = log_path(c);
	if (!rel)
		return { path: '', lines: [], truncated: false };
	let full = `${c.root}${rel}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return { path: rel, lines: [], truncated: false };
	let f = open(full, 'r');
	if (!f)
		return { path: rel, lines: [], truncated: false };
	let truncated = st.size > MAX_LOG_BYTES;
	if (truncated)
		f.seek(st.size - MAX_LOG_BYTES);
	let rows = split(f.read(MAX_LOG_BYTES) ?? '', '\n');
	f.close();
	// The first line of a tail is cut somewhere.
	if (truncated)
		shift(rows);
	rows = filter(rows, (l) => length(l) > 0);
	if (length(rows) > MAX_LOG_LINES) {
		rows = slice(rows, length(rows) - MAX_LOG_LINES);
		truncated = true;
	}
	return { path: rel, lines: rows, truncated };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'privoxy', [ INIT, action ]);
}

export { status, log, service };
