// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const SERVICES = {
	server: { init: '/etc/init.d/pppoe-server', bin: '/usr/sbin/pppoe-server', name: 'pppoe-server' },
	relay: { init: '/etc/init.d/pppoe-relay', bin: '/usr/sbin/pppoe-relay', name: 'pppoe-relay' }
};
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function list_networks(c) {
	let out = [];
	let seen = {};
	try {
		c.uci?.foreach('network', 'interface', (s) => {
			let n = s?.['.name'];
			if (type(n) == 'string' && length(n) > 0 && n != 'loopback' && !seen[n]) {
				seen[n] = true;
				push(out, n);
			}
		});
	} catch (e) {
		// Ignore missing network config.
	}
	return out;
}

function daemon_state(c, spec) {
	let installed = !!(stat(`${c.root}${spec.init}`) && stat(`${c.root}${spec.bin}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${spec.name}`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: spec.name })?.[spec.name];
	let pids = [];
	let instances = 0;
	for (let k, inst in svc?.instances ?? {}) {
		if (inst?.running) {
			instances++;
			if (type(inst.pid) == 'int')
				push(pids, inst.pid);
		}
	}
	return {
		installed,
		enabled,
		running: instances > 0,
		instances,
		pids
	};
}

function status(ctx) {
	let c = context(ctx);
	let job = job_status(c, 'rp-pppoe-server');
	delete job.log;
	return {
		server: daemon_state(c, SERVICES.server),
		relay: daemon_state(c, SERVICES.relay),
		networks: list_networks(c),
		job
	};
}

function service(ctx, target, action) {
	let spec = type(target) == 'string' ? SERVICES[target] : null;
	if (!spec)
		return STATUS.INVALID_ARGUMENT;
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	if (!stat(`${c.root}${spec.init}`))
		return STATUS.NOT_FOUND;
	return start(c, 'rp-pppoe-server', [ spec.init, action ]);
}

export { status, service };
