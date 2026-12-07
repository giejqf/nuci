// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lstat, readfile } from 'fs';
import { context } from 'nuci.util';

const MAX_BYTES = 65536;
const MAX_ENTRIES = 512;

function find_services_file(uci, cfg) {
	let path = null;
	if (!uci)
		return null;
	try {
		uci.foreach(cfg, 'LoadPlugin', (s) => {
			if (path != null)
				return;
			if (s?.ignore == '1' || s?.ignore == 'yes' || s?.ignore == 'true')
				return;
			if (type(s?.library) == 'string' && index(s.library, 'olsrd_nameservice') == 0) {
				if (type(s.services_file) == 'string' && length(s.services_file) > 0)
					path = s.services_file;
			}
		});
	} catch (e) {
		// Config may not exist.
	}
	return path;
}

function parse_services(raw, proto, out) {
	if (type(raw) != 'string')
		return;
	for (let line in split(raw, '\n')) {
		if (length(out) >= MAX_ENTRIES)
			break;
		let s = trim(line);
		if (length(s) == 0 || substr(s, 0, 1) == '#')
			continue;
		let hash = index(s, '#');
		let left = hash >= 0 ? trim(substr(s, 0, hash)) : s;
		let source = hash >= 0 ? trim(substr(s, hash + 1)) : '';
		let fields = split(replace(left, /\t/g, ''), '|');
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
			source,
			proto
		});
	}
}

function read_source(c, cfg, proto, out) {
	let path = find_services_file(c.uci, cfg);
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
