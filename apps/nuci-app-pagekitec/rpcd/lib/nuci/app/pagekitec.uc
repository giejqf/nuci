// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/pagekitec';
const DAEMON = '/usr/bin/pagekitec';
const STATUS_JSON = '/tmp/pagekite.status.json';
const MAX_STATUS_BYTES = 16384;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function read_runtime_summary(c) {
	let path = `${c.root}${STATUS_JSON}`;
	let st = lstat(path);
	if (!st || st.type != 'file')
		return null;
	let raw = readfile(path, MAX_STATUS_BYTES);
	if (type(raw) != 'string' || length(trim(raw)) == 0)
		return null;
	try {
		let obj = json(raw);
		if (type(obj) != 'object')
			return null;
		return {
			status_code: type(obj.status_code) == 'int' ? obj.status_code : null,
			status_text: type(obj.status_text) == 'string' ? obj.status_text : '',
			live_streams: type(obj.live_streams) == 'int' ? obj.live_streams : 0,
			live_frontends: type(obj.live_frontends) == 'int' ? obj.live_frontends : 0,
			live_kites: type(obj.live_kites) == 'int' ? obj.live_kites : 0
		};
	} catch (e) {
		return null;
	}
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && (stat(`${c.root}${DAEMON}`) || stat(`${c.root}/usr/sbin/pagekitec`)));
	let svc = c.ubus?.call('service', 'list', { name: 'pagekitec' })?.pagekitec;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'pagekitec');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]pagekitec`) ?? []) > 0,
		running,
		pid,
		runtime: running ? read_runtime_summary(c) : null,
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'pagekitec', [ INIT, action ]);
}

export { status, service };
