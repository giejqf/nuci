// SPDX-License-Identifier: Apache-2.0
'use strict';

import { open, lstat, glob } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/natmap';
const STATUS_DIR = '/var/run/natmap';
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ]
};

function owner(ctx, s) {
	let c = context(ctx);
	return s?.uid == (c.root ? lstat(c.root)?.uid : 0);
}

function read_mapping(ctx, pid) {
	if (type(pid) != 'int' || pid <= 0)
		return null;
	let c = context(ctx);
	let dir = lstat(c.root + STATUS_DIR);
	if (!dir || dir.type != 'directory' || !owner(c, dir))
		return null;
	let path = `${c.root}${STATUS_DIR}/${pid}.json`;
	let st = lstat(path);
	if (!st || st.type != 'file' || !owner(c, st) || st.size > 4096)
		return null;
	let f = open(path, 're');
	if (!f)
		return null;
	let text = f.read(4097) ?? '';
	f.close();
	if (length(text) > 4096)
		return null;
	try {
		let data = json(text);
		if (type(data) != 'object')
			return null;
		let ip = type(data.ip) == 'string' && iptoarr(data.ip) != null ? data.ip : null;
		let port = type(data.port) == 'int' && data.port >= 0 && data.port <= 65535 ? data.port : null;
		let inner_port = type(data.inner_port) == 'int' && data.inner_port >= 0 && data.inner_port <= 65535 ? data.inner_port : null;
		let protocol = type(data.protocol) == 'string' && index([ 'tcp', 'udp' ], lc(data.protocol)) >= 0 ? lc(data.protocol) : null;
		return { ip, port, inner_port, protocol };
	} catch (e) {
		return null;
	}
}

function interfaces(ctx) {
	let c = context(ctx);
	let out = [];
	for (let iface in c.ubus?.call('network.interface', 'dump', {})?.interface ?? []) {
		let name = iface?.interface;
		if (type(name) == 'string' && length(name) <= 32 && match(name, /^[A-Za-z0-9_.-]+$/s) && index(out, name) < 0 && length(out) < 64)
			push(out, name);
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'natmap' })?.natmap;
	let running = false;
	let instances = {};
	let count = 0;
	for (let name, inst in svc?.instances ?? {}) {
		if (count++ >= 64)
			break;
		let active = !!inst?.running;
		if (active)
			running = true;
		let pid = active && type(inst?.pid) == 'int' ? inst.pid : null;
		let mapped = pid ? read_mapping(c, pid) : null;
		instances[name] = {
			running: active,
			pid,
			ip: mapped?.ip ?? null,
			port: mapped?.port ?? null,
			inner_port: mapped?.inner_port ?? null,
			protocol: mapped?.protocol ?? null
		};
	}
	let job = job_status(c, 'natmap');
	delete job.log;
	return {
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]natmap`) ?? []) > 0,
		running,
		instances,
		interfaces: interfaces(c),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index([ 'start', 'stop', 'restart', 'enable', 'disable' ], action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'natmap', ACTIONS[action]);
}

export {
	STATUS_DIR,
	read_mapping,
	interfaces,
	status,
	service
};
