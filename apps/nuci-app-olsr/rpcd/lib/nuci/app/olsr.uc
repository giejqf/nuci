// SPDX-License-Identifier: Apache-2.0
'use strict';

import { basename, glob, lstat, popen, readfile, stat } from 'fs';
import { context, shell_quote } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const DAEMON = '/usr/sbin/olsrd';
const TARGETS = {
	olsrd: '/etc/init.d/olsrd',
	olsrd6: '/etc/init.d/olsrd6'
};
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
const TABLES = [
	'all',
	'links',
	'neighbors',
	'routes',
	'hna',
	'mid',
	'topology',
	'interfaces',
	'gateways',
	'sgw',
	'version'
];
const MAX_JSON_BYTES = 262144;
const MAX_HOSTS_BYTES = 65536;

function parse_port(val, fallback) {
	if (type(val) == 'int' && val >= 1 && val <= 65535)
		return val;
	if (type(val) == 'string' && match(val, /^[0-9]+$/)) {
		let n = int(val);
		if (n >= 1 && n <= 65535)
			return n;
	}
	return fallback;
}

function find_plugin_option(uci, cfg, lib_prefix, opt) {
	let found = null;
	if (!uci)
		return found;
	try {
		uci.foreach(cfg, 'LoadPlugin', (s) => {
			if (found != null)
				return;
			if (s?.ignore == '1' || s?.ignore == 'yes' || s?.ignore == 'true')
				return;
			if (type(s?.library) == 'string' && index(s.library, lib_prefix) == 0) {
				if (type(s[opt]) == 'string' && length(s[opt]) > 0)
					found = s[opt];
			}
		});
	} catch (e) {
		// Config may not exist yet.
	}
	return found;
}

function daemon_state(c, name) {
	let init = TARGETS[name];
	let installed = !!(stat(`${c.root}${init}`) && stat(`${c.root}${DAEMON}`));
	let svc = c.ubus?.call('service', 'list', { name })?.[name];
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${name}`) ?? []) > 0;
	let port = parse_port(find_plugin_option(c.uci, name, 'olsrd_jsoninfo', 'port'), 9090);
	return { installed, enabled, running, pid, port };
}

function list_plugins(c) {
	let out = [];
	let seen = {};
	for (let p in glob(`${c.root}/usr/lib/olsrd_*.so*`) ?? []) {
		let b = basename(p);
		if (!seen[b]) {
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
	let job = job_status(c, 'olsr');
	delete job.log;
	return {
		v4: daemon_state(c, 'olsrd'),
		v6: daemon_state(c, 'olsrd6'),
		has_ipip: length(glob(`${c.root}/etc/modules.d/*-ipip`) ?? []) > 0,
		plugins: list_plugins(c),
		networks: list_networks(c),
		job
	};
}

function query_jsoninfo(ctx, proto, port, table) {
	if (ctx?.query)
		return ctx.query(proto, port, table);
	let host = proto == 6 ? '::1' : '127.0.0.1';
	let p = popen(`printf '/%s\\n' ${shell_quote(table)} | nc ${shell_quote(host)} ${port} 2>/dev/null`, 'r');
	if (!p)
		return null;
	let raw = p.read(MAX_JSON_BYTES);
	p.close();
	if (type(raw) != 'string' || length(trim(raw)) == 0)
		return null;
	let start_idx = index(raw, '{');
	if (start_idx < 0)
		return null;
	try {
		return json(substr(raw, start_idx));
	} catch (e) {
		return null;
	}
}

function read_hosts_map(c) {
	let hosts = {};
	for (let cfg in [ 'olsrd', 'olsrd6' ]) {
		let path = find_plugin_option(c.uci, cfg, 'olsrd_nameservice', 'hosts_file');
		if (!path || index(path, '..') >= 0 || substr(path, 0, 1) != '/')
			continue;
		let full = `${c.root}${path}`;
		let st = lstat(full);
		if (!st || st.type != 'file')
			continue;
		let raw = readfile(full, MAX_HOSTS_BYTES);
		if (!raw)
			continue;
		for (let line in split(raw, '\n')) {
			let trimmed = trim(replace(line, /#.*$/, ''));
			if (length(trimmed) == 0)
				continue;
			let parts = filter(split(trimmed, /[ \t]+/), (s) => length(s) > 0);
			if (length(parts) >= 2)
				hosts[parts[0]] = parts[1];
		}
	}
	return hosts;
}

function info(ctx, table) {
	let tname = type(table) == 'string' && length(table) > 0 ? table : 'all';
	if (index(TABLES, tname) < 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let v4st = daemon_state(c, 'olsrd');
	let v6st = daemon_state(c, 'olsrd6');
	let v4 = v4st.running ? query_jsoninfo(ctx, 4, v4st.port, tname) : null;
	let v6 = v6st.running ? query_jsoninfo(ctx, 6, v6st.port, tname) : null;
	return {
		table: tname,
		v4,
		v6,
		hosts: read_hosts_map(c)
	};
}

function service(ctx, target, action) {
	if (type(target) != 'string' || !TARGETS[target])
		return STATUS.INVALID_ARGUMENT;
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'olsr', [ TARGETS[target], action ]);
}

export { status, info, service, find_plugin_option, read_hosts_map };
