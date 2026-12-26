// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/ustreamer';
const DAEMON = '/usr/bin/ustreamer';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

// The value after one of ustreamer's own options. The command also holds the
// password, so nothing else of it leaves the router.
function argument(command, name) {
	let i = index(command ?? [], name);
	return i > 0 && type(command[i + 1]) == 'string' ? command[i + 1] : null;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]ustreamer`) ?? []) > 0;
	let version = '';
	if (installed) {
		let v = c.run([ DAEMON, '--version' ]);
		if (type(v) == 'string')
			version = trim(v);
	}
	let raw_devs = glob(`${c.root}/dev/video*`) ?? [];
	let devices = [];
	let prefix_len = length(c.root);
	for (let p in raw_devs) {
		push(devices, prefix_len > 0 ? substr(p, prefix_len) : p);
	}

	let svc = c.ubus?.call('service', 'list', { name: 'ustreamer' })?.ustreamer;
	let instances = [];
	let running = false;
	for (let name, inst in svc?.instances ?? {}) {
		let up = !!inst?.running;
		if (up)
			running = true;
		push(instances, {
			name,
			running: up,
			pid: type(inst?.pid) == 'int' ? inst.pid : null,
			device: argument(inst?.command, '--device'),
			port: argument(inst?.command, '--port')
		});
	}
	let job = job_status(c, 'ustreamer');
	delete job.log;

	return { installed, enabled, running, version, devices, instances, job };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'ustreamer', [ INIT, action ]);
}

export { status, service };
