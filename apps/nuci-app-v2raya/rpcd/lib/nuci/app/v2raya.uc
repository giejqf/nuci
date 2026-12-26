// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, open, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/v2raya';
const DAEMON = '/usr/bin/v2raya';
const LOG_DIR = '/var/log/v2raya';
const LOG_FILE = '/var/log/v2raya/v2raya.log';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const MAX_LOG_BYTES = 32768;
const MAX_LOG_LINES = 200;

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]v2raya`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'v2raya' })?.v2raya;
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
	let job = job_status(c, 'v2raya');
	delete job.log;

	return { installed, enabled, running, instances, job };
}

function log(ctx) {
	let c = context(ctx);
	let dir_st = lstat(`${c.root}${LOG_DIR}`);
	if (!dir_st || dir_st.type != 'directory')
		return { exists: false, content: '' };

	let full = `${c.root}${LOG_FILE}`;
	let st = lstat(full);
	if (!st)
		return { exists: false, content: '' };
	if (st.type != 'file')
		return STATUS.PERMISSION_DENIED;

	let f = open(full, 'r');
	if (!f)
		return STATUS.PERMISSION_DENIED;
	let cut = st.size > MAX_LOG_BYTES;
	if (cut)
		f.seek(st.size - MAX_LOG_BYTES);
	let lines = split(trim(f.read(MAX_LOG_BYTES) ?? ''), '\n');
	f.close();
	// The tail starts inside a line.
	if (cut)
		shift(lines);
	if (length(lines) > MAX_LOG_LINES)
		lines = slice(lines, -MAX_LOG_LINES);

	return { exists: true, content: join('\n', lines) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'v2raya', [ INIT, action ]);
}

export { status, log, service };
