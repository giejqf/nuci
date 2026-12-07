// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/p910nd';
const DAEMON = '/usr/sbin/p910nd';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function list_lp_devices(c) {
	let out = [];
	let seen = {};
	for (let pat in [ '/dev/lp*', '/dev/usb/lp*' ]) {
		for (let p in glob(`${c.root}${pat}`) ?? []) {
			let st = stat(p);
			if (!st || (st.type != 'char' && c.root == ''))
				continue;
			let rel = c.root ? substr(p, length(c.root)) : p;
			if (!seen[rel]) {
				seen[rel] = true;
				push(out, rel);
			}
		}
	}
	return sort(out);
}

function list_addresses(c) {
	let out = [];
	let seen = {};
	let dump = c.ubus?.call('network.interface', 'dump', {});
	for (let iface in dump?.interface ?? []) {
		let label = iface?.interface ?? '';
		for (let a in iface?.['ipv4-address'] ?? []) {
			let ip = a?.address;
			if (type(ip) == 'string' && length(ip) > 0 && !seen[ip]) {
				seen[ip] = true;
				push(out, { address: ip, iface: label });
			}
		}
		for (let a in iface?.['ipv6-address'] ?? []) {
			let ip = a?.address;
			if (type(ip) == 'string' && length(ip) > 0 && !seen[ip]) {
				seen[ip] = true;
				push(out, { address: ip, iface: label });
			}
		}
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let svc = c.ubus?.call('service', 'list', { name: 'p910nd' })?.p910nd;
	let running = false;
	let instances = [];
	for (let name, inst in svc?.instances ?? {}) {
		let is_run = !!inst?.running;
		if (is_run)
			running = true;
		push(instances, {
			name,
			running: is_run,
			pid: type(inst?.pid) == 'int' ? inst.pid : null,
			command: type(inst?.command) == 'array' ? inst.command : []
		});
	}
	let job = job_status(c, 'p910nd');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]p910nd`) ?? []) > 0,
		running,
		instances,
		devices: list_lp_devices(c),
		addresses: list_addresses(c),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'p910nd', [ INIT, action ]);
}

export { status, service };
