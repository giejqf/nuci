// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lstat, readfile } from 'fs';
import { context } from 'nuci.util';
import { find_plugin_option } from 'nuci.app.olsr';

const MAX_BYTES = 65536;
const MAX_ENTRIES = 512;
// What olsrd writes instead of an address after this router's own services.
const OWN = 'my own service';

function parse_services(raw, proto, out) {
	if (type(raw) != 'string')
		return;
	let seen = {};
	for (let line in split(raw, '\n')) {
		if (length(out) >= MAX_ENTRIES)
			break;
		let s = trim(line);
		if (length(s) == 0 || substr(s, 0, 1) == '#' || seen[s])
			continue;
		seen[s] = true;
		let hash = index(s, '#');
		let left = hash >= 0 ? trim(substr(s, 0, hash)) : s;
		let source = hash >= 0 ? trim(substr(s, hash + 1)) : '';
		let fields = split(replace(left, /\t/gs, ''), '|');
		if (length(fields) < 3)
			continue;
		let url = trim(fields[0]);
		let protocol = trim(fields[1]);
		let description = trim(join('|', slice(fields, 2)));
		if (length(url) == 0)
			continue;
		push(out, {
			url,
			protocol,
			description,
			source: source == OWN ? '' : source,
			own: source == OWN,
			proto
		});
	}
}

function read_source(c, cfg, proto, out) {
	let path = find_plugin_option(c.uci, cfg, 'olsrd_nameservice', 'services_file',
		'/var/run/services_olsr');
	if (!path)
		return false;
	if (substr(path, 0, 1) != '/' || index(path, '..') >= 0)
		return true;
	let full = `${c.root}${path}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return true;
	let raw = readfile(full, MAX_BYTES);
	if (raw != null)
		parse_services(raw, proto, out);
	return true;
}

function list(ctx) {
	let c = context(ctx);
	let services = [];
	let v4_configured = read_source(c, 'olsrd', 'ipv4', services);
	let v6_configured = read_source(c, 'olsrd6', 'ipv6', services);
	return {
		v4_configured,
		v6_configured,
		services
	};
}

export { list, parse_services };
