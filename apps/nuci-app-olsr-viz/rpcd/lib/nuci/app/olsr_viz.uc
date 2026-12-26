// SPDX-License-Identifier: Apache-2.0
'use strict';

import { context } from 'nuci.util';
import { find_plugin_option, parse_port, read_hosts_map } from 'nuci.app.olsr';

const FETCH = '/bin/uclient-fetch';
const MAX_BYTES = 2097152;
const MAX_NODES = 256;
const MAX_EDGES = 1024;

function is_ipv4(s) {
	return type(s) == 'string' && !!match(s, /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/s);
}

// Data rows of every "Table: <name>" block, split into columns.
function tables(raw) {
	let out = {};
	let rows = null;
	let header = false;
	for (let line in split(raw ?? '', '\n')) {
		let s = trim(line);
		if (length(s) == 0) {
			rows = null;
		} else if (index(s, 'Table: ') == 0) {
			let name = substr(s, 7);
			rows = out[name] ?? [];
			out[name] = rows;
			header = true;
		} else if (header) {
			header = false;
		} else if (rows) {
			push(rows, filter(split(s, /[ \t]+/s), (p) => length(p) > 0));
		}
	}
	return out;
}

function parse_txtinfo(raw, hosts) {
	let t = tables(raw);
	// Links and routes name interface addresses, the topology main addresses:
	// draw a router with several interfaces as one node.
	let main = {};
	for (let cols in t.MID ?? [])
		for (let alias in slice(cols, 1))
			main[alias] = cols[0];
	let own = filter(map(t.Interfaces ?? [], (cols) => cols[4]), is_ipv4);
	let known = {};
	for (let cols in t.Topology ?? [])
		known[cols[1]] = true;
	let self = filter(own, (ip) => known[ip])[0] ?? own[0];
	for (let ip in own)
		main[ip] = self;

	let node_map = {};
	let edge_map = {};
	let truncated = false;

	function touch_node(addr) {
		let ip = main[addr] ?? addr;
		if (!is_ipv4(ip))
			return null;
		if (!node_map[ip]) {
			if (length(node_map) >= MAX_NODES) {
				truncated = true;
				return null;
			}
			node_map[ip] = {
				ip,
				hostname: hosts[ip] ?? '',
				metric: null,
				local: false,
				hnas: []
			};
		}
		return node_map[ip];
	}

	function near(node, hops) {
		if (node && (node.metric == null || node.metric > hops))
			node.metric = hops;
	}

	// The first report of an edge wins: this router's own links come first.
	function touch_edge(from, to, etx) {
		let a = touch_node(from);
		let b = touch_node(to);
		if (!a || !b || a.ip == b.ip)
			return;
		let key = a.ip < b.ip ? `${a.ip}|${b.ip}` : `${b.ip}|${a.ip}`;
		if (edge_map[key])
			return;
		if (length(edge_map) >= MAX_EDGES) {
			truncated = true;
			return;
		}
		edge_map[key] = { from: a.ip, to: b.ip, etx };
	}

	if (self) {
		let node = touch_node(self);
		node.local = true;
		near(node, 0);
	}
	for (let cols in t.Links ?? [])
		if (length(cols) >= 6) {
			near(touch_node(cols[0]), 0);
			near(touch_node(cols[1]), 1);
			touch_edge(cols[0], cols[1], cols[5]);
		}
	for (let cols in t.Topology ?? [])
		if (length(cols) >= 5)
			touch_edge(cols[0], cols[1], cols[4]);
	for (let cols in t.HNA ?? [])
		if (length(cols) >= 2) {
			let node = touch_node(cols[1]);
			if (node && index(node.hnas, cols[0]) < 0)
				push(node.hnas, cols[0]);
		}
	for (let cols in t.Routes ?? []) {
		let dest = match(cols[0], /^([0-9.]+)\/32$/s);
		if (dest && match(cols[2] ?? '', /^[0-9]+$/s))
			near(touch_node(dest[1]), int(cols[2]));
	}

	return {
		nodes: map(sort(keys(node_map)), (ip) => node_map[ip]),
		edges: map(sort(keys(edge_map)), (key) => edge_map[key]),
		truncated
	};
}

function graph(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'olsrd' })?.olsrd;
	let running = false;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running)
			running = true;
	let port = parse_port(find_plugin_option(c.uci, 'olsrd', 'olsrd_txtinfo', 'port'), 2006);
	// txtinfo answers HTTP; the timeout keeps a hung daemon from blocking rpcd.
	let raw = running
		? c.run([ FETCH, '-q', '-T', '3', '-O', '-', `http://127.0.0.1:${port}/all` ])
		: null;
	if (length(raw ?? '') > MAX_BYTES)
		raw = null;
	return { running, port, ...parse_txtinfo(raw, raw ? read_hosts_map(c) : {}) };
}

export { graph, parse_txtinfo };
