// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lsdir, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/ser2net';
const DAEMON = '/usr/sbin/ser2net';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function list_serial_devices(root) {
	let out = [];
	let seen = {};
	for (let pattern in [ '/dev/ttyUSB*', '/dev/ttyACM*', '/dev/ttyAMA*', '/dev/ttyS*' ]) {
		for (let path in glob(`${root}${pattern}`) ?? []) {
			let dev = length(root) > 0 ? substr(path, length(root)) : path;
			if (!seen[dev]) {
				seen[dev] = true;
				push(out, dev);
			}
		}
	}
	return out;
}

function list_leds(root) {
	let out = [];
	for (let entry in lsdir(`${root}/sys/class/leds`) ?? [])
		if (length(entry) > 0 && substr(entry, 0, 1) != '.')
			push(out, entry);
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]ser2net`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'ser2net' })?.ser2net;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'ser2net');
	delete job.log;
	return {
		installed,
		enabled,
		running,
		pid,
		serial_devices: list_serial_devices(c.root),
		leds: list_leds(c.root),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'ser2net', [ INIT, action ]);
}

export { status, service };
