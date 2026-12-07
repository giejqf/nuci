// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lstat, popen, readfile } from 'fs';
import { context } from 'nuci.util';

const MAX_BYTES = 262144;
const MAX_HOSTS_BYTES = 65536;
const MAX_NODES = 256;
const MAX_EDGES = 1024;

function is_ipv4(s) {
	return type(s) == 'string' && !!match(s, /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/);
}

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

function find_plugin_opt(uci, lib_prefix, opt) {
	let found = null;
	if (!uci)
		return null;
	try {
		uci.foreach('olsrd', 'LoadPlugin', (s) => {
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
		// Ignore missing olsrd config.
	}
	return found;
}

function read_hosts(c) {
	let map = {};
	let path = find_plugin_opt(c.uci, 'olsrd_nameservice', 'hosts_file');
	if (!path || substr(path, 0, 1) != '/' || index(path, '..') >= 0)
		return map;
	let full = `${c.root}${path}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return map;
	let raw = readfile(full, MAX_HOSTS_BYTES);
	if (!raw)
		return map;
	for (let line in split(raw, '\n')) {
		let s = trim(replace(line, /#.*$/, ''));
		if (length(s) == 0)
			continue;
		let parts = filter(split(s, /[ \t]+/), (p) => length(p) > 0);
		if (length(parts) >= 2 && is_ipv4(parts[0]))
			map[parts[0]] = parts[1];
	}
	return map;
}

function parse_txtinfo(raw, hosts) {
	let node_map = {};
	let edge_map = {};
	let node_count = 0;
	let edge_count = 0;

	function touch_node(ip) {
		if (!is_ipv4(ip))
			return null;
		if (!node_map[ip]) {
			if (node_count >= MAX_NODES)
				return null;
			node_count++;
			node_map[ip] = {
				ip,
				hostname: hosts[ip] ?? '',
				metric: 99,
				local: false,
				hnas: []
			};
		}
		return node_map[ip];
	}

	function touch_edge(a, b, etx) {
		if (!touch_node(a) || !touch_node(b) || a == b)
			return;
		let key = a < b ? `${a}|${b}` : `${b}|${a}`;
		if (!edge_map[key]) {
			if (edge_count >= MAX_EDGES)
				return;
			edge_count++;
			edge_map[key] = { from: a, to: b, etx };
		} else {
			edge_map[key].etx = etx;
		}
	}

	let section = '';
	let skip_header = false;
	for (let line in split(raw ?? '', '\n')) {
		let s = trim(line);
		if (length(s) == 0) {
			section = '';
			skip_header = false;
			continue;
		}
		if (index(s, 'Table: ') == 0) {
			section = substr(s, 7);
			skip_header = true;
			continue;
		}
		if (skip_header) {
			skip_header = false;
			continue;
		}
		let cols = filter(split(s, /[ \t]+/), (p) => length(p) > 0);
		if (section == 'Interfaces' && length(cols) >= 5) {
			if (is_ipv4(cols[4])) {
				let n = touch_node(cols[4]);
				if (n) {
					n.local = true;
					n.metric = 0;
				}
			}
		} else if (section == 'Links' && length(cols) >= 6) {
			let n1 = touch_node(cols[0]);
			let n2 = touch_node(cols[1]);
			if (n1 && n1.metric > 0)
				n1.metric = 0;
			if (n2 && n2.metric > 1)
				n2.metric = 1;
			touch_edge(cols[0], cols[1], cols[5]);
		} else if (section == 'Topology' && length(cols) >= 5) {
			touch_edge(cols[0], cols[1], cols[4]);
		} else if (section == 'HNA' && length(cols) >= 2) {
			let n = touch_node(cols[1]);
			if (n && index(n.hnas, cols[0]) < 0)
				push(n.hnas, cols[0]);
		} else if (section == 'Routes' && length(cols) >= 3) {
			let slash = index(cols[0], '/');
			let dest_ip = slash > 0 ? substr(cols[0], 0, slash) : cols[0];
			let mask = slash > 0 ? substr(cols[0], slash + 1) : '';
			if (mask == '32' && is_ipv4(dest_ip) && match(cols[2], /^[0-9]+$/)) {
				let n = touch_node(dest_ip);
				let m = int(cols[2]);
				if (n && m < n.metric)
					n.metric = m;
			}
		}
	}

	let nodes = [];
	for (let ip in sort(keys(node_map)))
		push(nodes, node_map[ip]);
	let edges = [];
	for (let k in sort(keys(edge_map)))
		push(edges, edge_map[k]);
	return { nodes, edges };
}

function query_txtinfo(ctx, port) {
	if (ctx?.query)
		return ctx.query(port);
	let p = popen(`printf '/all\\n' | nc 127.0.0.1 ${port} 2>/dev/null`, 'r');
	if (!p)
		return null;
	let raw = p.read(MAX_BYTES);
	p.close();
	return type(raw) == 'string' && length(raw) > 0 ? raw : null;
}

function graph(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'olsrd' })?.olsrd;
	let running = false;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			break;
		}
	let port = parse_port(find_plugin_opt(c.uci, 'olsrd_txtinfo', 'port'), 2006);
	let raw = running ? query_txtinfo(ctx, port) : null;
	let hosts = read_hosts(c);
	let parsed = raw != null ? parse_txtinfo(raw, hosts) : { nodes: [], edges: [] };
	return {
		running,
		port,
		nodes: parsed.nodes,
		edges: parsed.edges
	};
}

export { graph, parse_txtinfo };
