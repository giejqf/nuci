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

// What `pagekitec -Y json:FILE` writes; the file outlives the process that wrote it.
const STATES = [ 'startup', 'connecting', 'updating_dns', 'flying', 'problems', 'rejected', 'no_network' ];

function read_runtime_summary(c, pid) {
	let path = `${c.root}${STATUS_JSON}`;
	let st = lstat(path);
	if (!st || st.type != 'file')
		return null;
	let raw = readfile(path, MAX_STATUS_BYTES);
	if (type(raw) != 'string' || length(trim(raw)) == 0)
		return null;
	try {
		let obj = json(raw);
		if (type(obj) != 'object' || obj.pagekitec_pid !== pid || index(STATES, obj.pagekitec_status) < 0)
			return null;
		return {
			state: obj.pagekitec_status,
			updated: type(obj.pagekitec_update_ts) == 'int' ? obj.pagekitec_update_ts : null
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
		runtime: pid == null ? null : read_runtime_summary(c, pid),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'pagekitec', [ INIT, action ]);
}

export { status, service };
