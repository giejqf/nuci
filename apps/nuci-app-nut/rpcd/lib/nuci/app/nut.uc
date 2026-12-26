// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, lsdir } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const TARGETS = {
	server: '/etc/init.d/nut-server',
	monitor: '/etc/init.d/nut-monitor',
	cgi: '/etc/init.d/nut-cgi'
};
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const TELEMETRY_KEYS = [
	'ups.status',
	'battery.charge',
	'battery.runtime',
	'ups.load',
	'ups.mfr',
	'ups.model',
	'device.mfr',
	'device.model',
	'input.voltage',
	'output.voltage'
];

function valid_name(s) {
	return type(s) == 'string' && length(s) <= 64 && match(s, /^[A-Za-z0-9][A-Za-z0-9_.-]*$/s) != null;
}

function valid_host(s) {
	if (type(s) != 'string' || !length(s) || length(s) > 128)
		return false;
	if (iptoarr(s) != null)
		return true;
	return length(s) <= 126 && match(s, /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/s) != null;
}

function valid_port(s) {
	return type(s) == 'string' && match(s, /^[1-9][0-9]{0,4}$/s) != null && +s <= 65535;
}

function list_drivers(ctx) {
	let c = context(ctx);
	let entries = lsdir(c.root + '/lib/nut') ?? [];
	let out = [];
	for (let name in sort(entries)) {
		if (length(out) >= 128)
			break;
		if (!valid_name(name))
			continue;
		let st = lstat(`${c.root}/lib/nut/${name}`);
		if (st?.type == 'file')
			push(out, name);
	}
	return out;
}

function has_ssl(ctx, bin) {
	let c = context(ctx);
	if (lstat(c.root + bin)?.type != 'file')
		return false;
	let out = c.run([ '/usr/bin/ldd', bin ]);
	return type(out) == 'string' && index(out, 'libssl.so') >= 0;
}

function parse_upsc(text) {
	if (type(text) != 'string' || !length(text))
		return null;
	let fields = {};
	let count = 0;
	for (let line in split(text, '\n')) {
		let idx = index(line, ':');
		if (idx <= 0)
			continue;
		let key = trim(substr(line, 0, idx));
		let val = trim(substr(line, idx + 1));
		if (index(TELEMETRY_KEYS, key) >= 0 && length(val) <= 128) {
			fields[key] = val;
			count++;
		}
	}
	return count > 0 ? fields : null;
}

function listen_target(ctx) {
	let host = '127.0.0.1';
	let port = null;
	let found = false;
	context(ctx).uci?.foreach('nut_server', 'listen_address', (r) => {
		if (found)
			return;
		if (valid_host(r.address)) {
			host = r.address;
			if (valid_port(r.port))
				port = r.port;
			found = true;
		}
	});
	if (index(host, ':') >= 0)
		host = `[${host}]`;
	return port ? `${host}:${port}` : host;
}

function read_ups(ctx, upsd_running) {
	if (!upsd_running)
		return [];
	let c = context(ctx);
	let target = listen_target(c);
	let names = [];
	c.uci?.foreach('nut_server', 'driver', (r) => {
		if (length(names) < 16 && valid_name(r['.name']))
			push(names, r['.name']);
	});
	let out = [];
	for (let name in names) {
		let raw = c.run([ '/usr/bin/upsc', `${name}@${target}` ]);
		let data = parse_upsc(raw);
		push(out, {
			name,
			target: `${name}@${target}`,
			online: data != null,
			data: data ?? {}
		});
	}
	return out;
}

function svc_info(ctx, name) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name })?.[name];
	let running = false;
	let instances = {};
	for (let k, inst in svc?.instances ?? {}) {
		let active = !!inst?.running;
		if (active)
			running = true;
		instances[k] = {
			running: active,
			pid: active && type(inst?.pid) == 'int' ? inst.pid : null
		};
	}
	return {
		running,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${name}`) ?? []) > 0,
		instances
	};
}

function status(ctx) {
	let c = context(ctx);
	let server = svc_info(c, 'nut-server');
	let monitor = svc_info(c, 'nut-monitor');
	let cgi_enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]nut-cgi`) ?? []) > 0;
	let upsd_running = !!server.instances.upsd?.running || server.running;
	let job = job_status(c, 'nut');
	delete job.log;
	return {
		server,
		monitor: {
			running: monitor.running,
			enabled: monitor.enabled,
			pid: monitor.instances.upsmon?.pid ?? null
		},
		cgi: {
			enabled: cgi_enabled,
			// No daemon: the pages read this list, written by start and removed by stop.
			published: lstat(c.root + '/var/etc/nut/hosts.conf')?.type == 'file'
		},
		drivers: list_drivers(c),
		ssl: {
			upsd: has_ssl(c, '/usr/sbin/upsd'),
			upsmon: has_ssl(c, '/usr/sbin/upsmon')
		},
		ups: read_ups(c, upsd_running),
		job
	};
}

function service(ctx, target, action) {
	if (type(target) != 'string' || index([ 'server', 'monitor', 'cgi' ], target) < 0)
		return STATUS.INVALID_ARGUMENT;
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'nut', [ TARGETS[target], action ]);
}

export {
	list_drivers,
	parse_upsc,
	status,
	service
};
