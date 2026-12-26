// SPDX-License-Identifier: Apache-2.0
'use strict';

import { basename, glob, stat } from 'fs';
import { context, list, read, read_int } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/ser2net';
const DAEMON = '/usr/sbin/ser2net';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

const MAX_DEVICES = 64;

// The kernel creates ttyS0 to ttyS15 whether or not there is a port behind
// them; those without hardware have the type 0.
function list_serial_devices(c) {
	let out = [];
	for (let kind in [ 'ttyUSB', 'ttyACM', 'ttyAMA', 'ttyS' ])
		for (let path in glob(`${c.root}/dev/${kind}*`) ?? []) {
			let name = basename(path);
			if (length(out) < MAX_DEVICES && read_int(c, `/sys/class/tty/${name}/type`) !== 0)
				push(out, `/dev/${name}`);
		}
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
	let leds = slice(list(c, '/sys/class/leds'), 0, MAX_DEVICES);
	let job = job_status(c, 'ser2net');
	delete job.log;
	return {
		installed,
		enabled,
		running,
		pid,
		serial_devices: list_serial_devices(c),
		leds,
		led_trigger: length(leds) > 0 && match(read(c, `/sys/class/leds/${leds[0]}/trigger`) ?? '',
			/(^|[ [])transient([] \n]|$)/s) != null,
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'ser2net', [ INIT, action ]);
}

export { status, service };
