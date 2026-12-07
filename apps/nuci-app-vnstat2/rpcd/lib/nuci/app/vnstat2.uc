// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/vnstat';
const DAEMON = '/usr/sbin/vnstatd';
const CLI = '/usr/bin/vnstat';
const VNSTATI = '/usr/bin/vnstati';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const GRAPH_MODES = [ 's', 't', '5', 'h', 'd', 'm', 'y' ];

function valid_iface(name) {
	return type(name) == 'string' && !!match(name, /^[a-zA-Z0-9._:@-]{1,32}$/);
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${CLI}`));
	let has_vnstati = !!stat(`${c.root}${VNSTATI}`);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]vnstat`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'vnstat' })?.vnstat;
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

	let db_interfaces = [];
	let stats = null;
	if (installed) {
		let iflist = c.run([ CLI, '--dbiflist', '1' ]);
		if (type(iflist) == 'string') {
			for (let line in split(trim(iflist), '\n')) {
				let n = trim(line);
				if (length(n) > 0 && valid_iface(n))
					push(db_interfaces, n);
			}
		}
		let raw_json = c.run([ CLI, '--json' ]);
		if (type(raw_json) == 'string' && length(trim(raw_json)) > 0) {
			try {
				stats = json(raw_json);
			} catch (e) {
				stats = null;
			}
		}
	}

	let job = job_status(c, 'vnstat2');
	delete job.log;

	return {
		installed,
		has_vnstati,
		enabled,
		running,
		db_interfaces,
		stats,
		instances,
		job
	};
}

function graph(ctx, iface, mode) {
	if (!valid_iface(iface) || type(mode) != 'string' || index(GRAPH_MODES, mode) < 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	if (!stat(`${c.root}${VNSTATI}`))
		return { available: false, png_base64: '' };
	let raw = c.run([ VNSTATI, `-${mode}`, '-i', iface, '-o', '-' ]);
	if (type(raw) != 'string' || length(raw) < 8 || substr(raw, 1, 3) != 'PNG')
		return { available: false, png_base64: '' };
	return { available: true, png_base64: b64enc(raw) };
}

function remove_iface(ctx, iface) {
	if (!valid_iface(iface))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let code = c.spawn([ CLI, '--remove', '-i', iface, '--force' ]);
	return { ok: code == 0, iface };
}

function reset_iface(ctx, iface) {
	if (!valid_iface(iface))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	c.spawn([ CLI, '--remove', '-i', iface, '--force' ]);
	let code = c.spawn([ CLI, '--add', '--force', '-i', iface ]);
	return { ok: code == 0, iface };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'vnstat2', [ INIT, action ]);
}

export { status, graph, remove_iface, reset_iface, service };
