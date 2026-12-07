// SPDX-License-Identifier: Apache-2.0
'use strict';

import { basename, glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/openwisp-config';
const DAEMON = '/usr/sbin/openwisp-config';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function list_devices(c) {
	let out = [];
	let seen = {};
	for (let p in glob(`${c.root}/sys/class/net/*`) ?? []) {
		let b = basename(p);
		if (b != 'lo' && !seen[b]) {
			seen[b] = true;
			push(out, b);
		}
	}
	return sort(out);
}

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
	let svc = c.ubus?.call('service', 'list', { name: 'openwisp-config' })?.['openwisp-config'];
	let running = false;
	let pid = null;
	let exit_code = null;
	for (let k, inst in svc?.instances ?? {}) {
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			exit_code = null;
			break;
		}
		if (type(inst?.exit_code) == 'int')
			exit_code = inst.exit_code;
	}
	let job = job_status(c, 'openwisp');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]openwisp-config`) ?? []) > 0,
		running,
		pid,
		exit_code,
		devices: list_devices(c),
		networks: list_networks(c),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'openwisp', [ INIT, action ]);
}

export { status, service };
