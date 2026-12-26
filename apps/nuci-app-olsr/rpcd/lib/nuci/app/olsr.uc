// SPDX-License-Identifier: Apache-2.0
'use strict';

import { basename, glob, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const DAEMON = '/usr/sbin/olsrd';
const FETCH = '/bin/uclient-fetch';
const TARGETS = {
	olsrd: '/etc/init.d/olsrd',
	olsrd6: '/etc/init.d/olsrd6'
};
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];
// Everything the page shows, without the configuration and plugin dumps of /all.
const QUERY = 'interfaces/links/routes/hna/mid/topology';
const MAX_JSON_BYTES = 2097152;
const MAX_ROWS = 512;
const MAX_HOSTS_BYTES = 65536;

function parse_port(val, fallback) {
	if (type(val) == 'int' && val >= 1 && val <= 65535)
		return val;
	if (type(val) == 'string' && match(val, /^[0-9]+$/s)) {
		let n = int(val);
		if (n >= 1 && n <= 65535)
			return n;
	}
	return fallback;
}

// The values /lib/functions.sh (config_get_bool) takes as true.
function flag(v) {
	return index([ '1', 'on', 'true', 'enabled', 'yes' ], v) >= 0;
}

// First active LoadPlugin section whose library name starts with `lib_prefix`.
function find_plugin(uci, cfg, lib_prefix) {
	let found = null;
	try {
		uci?.foreach(cfg, 'LoadPlugin', (s) => {
			if (found == null && !flag(s.ignore) &&
			    type(s.library) == 'string' && index(s.library, lib_prefix) == 0)
				found = s;
		});
	} catch (e) {
		// Config may not exist yet.
	}
	return found;
}

// An option of that plugin: null without the plugin, `fallback` (the plugin's
// own default) while it is not set.
function find_plugin_option(uci, cfg, lib_prefix, opt, fallback) {
	let plugin = find_plugin(uci, cfg, lib_prefix);
	if (!plugin)
		return null;
	let v = plugin[opt];
	return type(v) == 'string' && length(v) > 0 ? v : fallback;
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
	let plugin = find_plugin(c.uci, name, 'olsrd_jsoninfo');
	let port = parse_port(plugin?.port, 9090);
	return { installed, enabled, running, pid, port, jsoninfo: plugin != null };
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

function text(v) {
	return type(v) == 'string' ? v : '';
}

function number(v) {
	return type(v) == 'int' || type(v) == 'double' ? v : null;
}

// The parts of a jsoninfo reply the page shows, at most MAX_ROWS rows a table.
function project(raw) {
	let truncated = false;
	function rows(list, fn) {
		if (type(list) != 'array')
			return [];
		if (length(list) > MAX_ROWS) {
			truncated = true;
			list = slice(list, 0, MAX_ROWS);
		}
		return map(filter(list, (r) => type(r) == 'object'), fn);
	}
	let out = {
		interfaces: rows(raw.interfaces, (i) => ({
			name: text(i.name),
			up: !!i.olsrInterface?.up,
			address: text(i.olsrInterface?.ipAddress),
			netmask: text(i.olsrInterface?.ipv4Netmask),
			mtu: number(i.olsrInterface?.mtu),
			mode: text(i.olsrInterface?.mode)
		})),
		links: rows(raw.links, (l) => ({
			local: text(l.localIP),
			remote: text(l.remoteIP),
			lq: number(l.linkQuality),
			nlq: number(l.neighborLinkQuality),
			etx: number(l.linkCost)
		})),
		routes: rows(raw.routes, (r) => ({
			destination: `${text(r.destination)}/${number(r.genmask) ?? 0}`,
			gateway: text(r.gateway),
			hops: number(r.metric),
			etx: number(r.rtpMetricCost),
			interface: text(r.networkInterface)
		})),
		hna: rows(raw.hna, (h) => ({
			destination: `${text(h.destination)}/${number(h.genmask) ?? 0}`,
			gateway: text(h.gateway)
		})),
		mid: rows(raw.mid, (m) => ({
			address: text(m.main?.ipAddress),
			aliases: filter(map(type(m.aliases) == 'array' ? m.aliases : [],
				(a) => text(a?.ipAddress)), length)
		})),
		topology: rows(raw.topology, (e) => ({
			destination: text(e.destinationIP),
			last_hop: text(e.lastHopIP),
			lq: number(e.linkQuality),
			nlq: number(e.neighborLinkQuality),
			etx: number(e.tcEdgeCost)
		}))
	};
	out.truncated = truncated;
	return out;
}

// jsoninfo answers HTTP; the timeout keeps a hung daemon from blocking rpcd.
function query_jsoninfo(c, proto, port) {
	let host = proto == 6 ? '[::1]' : '127.0.0.1';
	let raw = c.run([ FETCH, '-q', '-T', '3', '-O', '-', `http://${host}:${port}/${QUERY}` ]);
	if (!raw || length(raw) > MAX_JSON_BYTES)
		return null;
	let data = null;
	try {
		data = json(raw);
	} catch (e) {
		// Not a jsoninfo reply.
	}
	return type(data) == 'object' ? project(data) : null;
}

function read_hosts_map(c) {
	let hosts = {};
	for (let cfg in [ 'olsrd', 'olsrd6' ]) {
		let path = find_plugin_option(c.uci, cfg, 'olsrd_nameservice', 'hosts_file', '/var/run/hosts_olsr');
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
			let trimmed = trim(replace(line, /#.*$/s, ''));
			if (length(trimmed) == 0)
				continue;
			let parts = filter(split(trimmed, /[ \t]+/s), (s) => length(s) > 0);
			if (length(parts) >= 2)
				hosts[parts[0]] = parts[1];
		}
	}
	return hosts;
}

function info(ctx) {
	let c = context(ctx);
	let v4st = daemon_state(c, 'olsrd');
	let v6st = daemon_state(c, 'olsrd6');
	return {
		v4: v4st.running && v4st.jsoninfo ? query_jsoninfo(c, 4, v4st.port) : null,
		v6: v6st.running && v6st.jsoninfo ? query_jsoninfo(c, 6, v6st.port) : null,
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

export { status, info, service, parse_port, find_plugin, find_plugin_option, read_hosts_map };
