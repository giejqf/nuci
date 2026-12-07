// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/nextdns';
const MAX_LOG_BYTES = 65536;
const MAX_LOG_LINES = 200;
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ]
};

function status(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'nextdns' })?.nextdns;
	let running = false;
	let pid = null;
	for (let name, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'nextdns');
	delete job.log;
	return {
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]nextdns`) ?? []) > 0,
		running,
		pid,
		job
	};
}

function log(ctx) {
	let c = context(ctx);
	let raw = c.run([ '/sbin/logread', '-e', 'nextdns', '-l', `${MAX_LOG_LINES}` ]);
	if (raw == null)
		return { lines: [], truncated: false };
	let truncated = length(raw) > MAX_LOG_BYTES;
	let text = truncated ? substr(raw, length(raw) - MAX_LOG_BYTES) : raw;
	let rows = filter(split(text, '\n'), (l) => length(l) > 0);
	if (length(rows) > MAX_LOG_LINES) {
		rows = slice(rows, length(rows) - MAX_LOG_LINES);
		truncated = true;
	}
	return { lines: rows, truncated };
}

function service(ctx, action) {
	if (type(action) != 'string' || index([ 'start', 'stop', 'restart', 'enable', 'disable' ], action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'nextdns', ACTIONS[action]);
}

export { status, log, service };
