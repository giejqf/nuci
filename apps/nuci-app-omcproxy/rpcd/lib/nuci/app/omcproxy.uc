// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/omcproxy';
const DAEMON = '/usr/sbin/omcproxy';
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

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let svc = c.ubus?.call('service', 'list', { name: 'omcproxy' })?.omcproxy;
	let running = false;
	let pid = null;
	let active_proxies = [];
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			if (type(inst.command) == 'array') {
				for (let i = 1; i < length(inst.command); i++) {
					let arg = inst.command[i];
					if (type(arg) == 'string' && substr(arg, 0, 1) != '-')
						push(active_proxies, arg);
				}
			}
			break;
		}
	let job = job_status(c, 'omcproxy');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]omcproxy`) ?? []) > 0,
		running,
		pid,
		active_proxies,
		networks: list_networks(c),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'omcproxy', [ INIT, action ]);
}

export { status, service };
