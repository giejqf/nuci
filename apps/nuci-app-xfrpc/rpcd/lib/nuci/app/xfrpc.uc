// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/xfrpc';
const DAEMON = '/usr/bin/xfrpc';
const GENERATED_INI = '/var/etc/xfrpc.ini';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function redact_ini(text) {
	if (type(text) != 'string' || !length(text))
		return '';
	let out = [];
	for (let line in split(text, '\n')) {
		if (match(line, /^[ \t]*token[ \t]*=/s))
			push(out, 'token = [redacted]');
		else
			push(out, line);
	}
	return join('\n', out);
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]xfrpc`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'xfrpc' })?.xfrpc;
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

	let generated_ini = '';
	let ini_full = `${c.root}${GENERATED_INI}`;
	let st = lstat(ini_full);
	if (st && st.type == 'file')
		generated_ini = redact_ini(readfile(ini_full, 32768) ?? '');

	let job = job_status(c, 'xfrpc');
	delete job.log;

	return { installed, enabled, running, instances, generated_ini, job };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'xfrpc', [ INIT, action ]);
}

export { status, service };
