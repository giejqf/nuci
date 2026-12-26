// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/travelmate';
const SVC_BIN = '/usr/bin/travelmate-service.sh';
// Where travelmate 2.4.9 writes its state, unless `trm_rtfile` names another file.
const RUNTIME_JSON = '/var/run/travelmate/travelmate.runtime.json';
const LOGIN_SCRIPTS = '/etc/travelmate/*.login';
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];
const MAX_LOG_LINES = 150;

function runtime_path(option) {
	return match(option ?? '', /^\/(tmp|var\/run)\/[A-Za-z0-9._\/-]+$/s) && length(option) <= 128 && index(option, '..') < 0
		? option : RUNTIME_JSON;
}

function read_runtime(c, option) {
	let full = `${c.root}${runtime_path(option)}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return null;
	let raw = readfile(full, 32768);
	if (type(raw) != 'string' || trim(raw) == '')
		return null;
	try {
		let parsed = json(raw);
		return type(parsed?.data) == 'object' && length(parsed.data) ? parsed.data : null;
	} catch (e) {
		return null;
	}
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${SVC_BIN}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]travelmate`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'travelmate' })?.travelmate;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'travelmate');
	delete job.log;
	let option = (name) => {
		let v = c.uci?.get('travelmate', 'global', name);
		return type(v) == 'string' ? v : '';
	};

	return {
		installed,
		enabled,
		running,
		pid,
		// The service exits right after a start when one of these is missing.
		active: option('trm_enabled') == '1',
		iface: option('trm_iface'),
		runtime: read_runtime(c, option('trm_rtfile')),
		scripts: map(glob(`${c.root}${LOGIN_SCRIPTS}`) ?? [], (p) => substr(p, length(c.root))),
		job
	};
}

function log(ctx) {
	let c = context(ctx);
	// Its own lines are tagged trm-<version>[<pid>].
	let raw = c.run([ '/sbin/logread', '-e', 'trm-' ]);
	if (type(raw) != 'string' || trim(raw) == '')
		return { lines: [] };
	let all = filter(split(raw, '\n'), (l) => length(trim(l)) > 0);
	let n = length(all);
	let start_idx = n > MAX_LOG_LINES ? n - MAX_LOG_LINES : 0;
	return { lines: slice(all, start_idx) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'travelmate', [ INIT, action ]);
}

export { status, log, service };
