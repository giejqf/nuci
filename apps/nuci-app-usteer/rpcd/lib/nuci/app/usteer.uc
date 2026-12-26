// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/usteer';
const DAEMON = '/sbin/usteerd';
const MAX_NODES = 256;
const MAX_CLIENTS = 1024;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function safe_call(bus, obj, method) {
	if (!bus)
		return null;
	let res = bus.call(obj, method, {});
	return type(res) == 'object' ? res : null;
}

// Node and client data also comes from other hosts on the network: pass on
// known fields of the expected type only, and not more than fits a page.
function pick(info, types) {
	let out = {};
	for (let key, want in types)
		if (type(info?.[key]) == want)
			out[key] = info[key];
	return out;
}

const AP = { bssid: 'string', ssid: 'string', freq: 'int', n_assoc: 'int', max_assoc: 'int', noise: 'int', load: 'int' };

function access_points(nodes) {
	let out = {};
	for (let name, info in nodes) {
		if (length(out) >= MAX_NODES)
			break;
		out[name] = pick(info, AP);
		out[name].roam_events = pick(info?.roam_events, { source: 'int', target: 'int' });
	}
	return out;
}

function client_nodes(clients) {
	let out = {}, count = 0;
	for (let mac, nodes in clients) {
		if (count >= MAX_CLIENTS)
			break;
		out[mac] = {};
		for (let name, seen in nodes) {
			if (count++ >= MAX_CLIENTS)
				break;
			out[mac][name] = pick(seen, { connected: 'bool', signal: 'int' });
		}
	}
	return { rows: out, truncated: count >= MAX_CLIENTS };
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
	let clients = client_nodes(ubus_available ? (safe_call(c.ubus, 'usteer', 'get_clients') ?? {}) : {});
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
		local_info: access_points(local_info ?? {}),
		remote_info: access_points(remote_info),
		clients: clients.rows,
		truncated: clients.truncated || length(local_info) > MAX_NODES || length(remote_info) > MAX_NODES,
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
