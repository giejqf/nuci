// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/usteer';
const DAEMON = '/sbin/usteerd';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function safe_call(bus, obj, method) {
	if (!bus)
		return null;
	let res = bus.call(obj, method, {});
	return type(res) == 'object' ? res : null;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]usteer`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'usteer' })?.usteer;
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

	let local_info = running ? safe_call(c.ubus, 'usteer', 'local_info') : null;
	let ubus_available = local_info !== null;
	let remote_hosts = ubus_available ? (safe_call(c.ubus, 'usteer', 'remote_hosts') ?? {}) : {};
	let remote_info = ubus_available ? (safe_call(c.ubus, 'usteer', 'remote_info') ?? {}) : {};
	let clients = ubus_available ? (safe_call(c.ubus, 'usteer', 'get_clients') ?? {}) : {};
	let active_config = ubus_available ? (safe_call(c.ubus, 'usteer', 'get_config') ?? {}) : {};

	let job = job_status(c, 'usteer');
	delete job.log;

	return {
		installed,
		enabled,
		running,
		ubus_available,
		instances,
		remote_hosts,
		local_info: local_info ?? {},
		remote_info,
		clients,
		active_config,
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'usteer', [ INIT, action ]);
}

export { status, service };
