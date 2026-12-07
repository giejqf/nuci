// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/travelmate';
const SVC_BIN = '/usr/bin/travelmate-service.sh';
const RUNTIME_JSON = '/tmp/trm_runtime.json';
const IFACE_RE = /^[a-z0-9_]{1,15}$/;
const METRIC_RE = /^[0-9]{1,5}$/;
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];
const MAX_LOG_LINES = 150;

function read_runtime(root) {
	let full = `${root}${RUNTIME_JSON}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return null;
	let raw = readfile(full, 32768);
	if (type(raw) != 'string' || trim(raw) == '')
		return null;
	try {
		let parsed = json(raw);
		return type(parsed?.data) == 'object' ? parsed.data : (type(parsed) == 'object' ? parsed : null);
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

	return {
		installed,
		enabled,
		running,
		pid,
		runtime: read_runtime(c.root),
		job
	};
}

function log(ctx) {
	let c = context(ctx);
	let raw = c.run([ '/sbin/logread', '-e', 'travelmate' ]);
	if (type(raw) != 'string' || trim(raw) == '')
		return { lines: [] };
	let all = filter(split(raw, '\n'), (l) => length(trim(l)) > 0);
	let n = length(all);
	let start_idx = n > MAX_LOG_LINES ? n - MAX_LOG_LINES : 0;
	return { lines: slice(all, start_idx) };
}

function setup(ctx, iface, zone, metric) {
	let i = type(iface) == 'string' ? lc(trim(iface)) : '';
	let z = type(zone) == 'string' ? lc(trim(zone)) : '';
	let m = type(metric) == 'string' ? trim(metric) : '';
	if (!match(i, IFACE_RE) || !match(z, IFACE_RE) || !match(m, METRIC_RE))
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'travelmate', [ INIT, 'setup', i, z, m ]);
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'travelmate', [ INIT, action ]);
}

export { status, log, setup, service };
