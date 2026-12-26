// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/tinyproxy';
const DAEMON = '/usr/bin/tinyproxy';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function strip_tags(s) {
	return trim(replace(replace(s ?? '', /<[^>]*>/gs, ' '), /[ \t\r\n]+/gs, ' '));
}

function parse_stats_html(html) {
	if (type(html) != 'string' || html == '')
		return [];
	let out = [];
	let rows = split(html, /<\/tr>/is);
	for (let row in rows) {
		let m = match(row, /<t[hd][^>]*>([^<]+)<\/t[hd]>[ \t\r\n]*<td[^>]*>([^<]+)<\/td>/is);
		if (!m)
			continue;
		let label = strip_tags(m[1]);
		let value = strip_tags(m[2]);
		if (label != '' && value != '')
			push(out, { label, value });
	}
	if (length(out) == 0) {
		let lines = split(replace(html, /<br[^>]*>|<\/p>|<\/div>/gis, '\n'), '\n');
		for (let raw_line in lines) {
			let line = strip_tags(raw_line);
			let m = match(line, /^([A-Za-z][A-Za-z0-9 ()_-]+):[ \t]*(.+)$/s);
			if (m && length(m[1]) >= 3 && length(m[1]) <= 61)
				push(out, { label: trim(m[1]), value: trim(m[2]) });
		}
	}
	return out;
}

function read_port(c) {
	let port = 8888;
	let u = c.uci;
	if (u) {
		let all = u.get_all('tinyproxy');
		if (type(all) == 'object') {
			for (let name, sec in all) {
				if (sec?.['.type'] == 'tinyproxy') {
					let p = +(sec.Port ?? '');
					if (p >= 1 && p <= 65535)
						port = p;
					break;
				}
			}
		}
	}
	return port;
}

function fetch_stats(c, port) {
	let url = `http://127.0.0.1:${port}/`;
	let fetcher = null;
	if (stat(`${c.root}/bin/uclient-fetch`))
		fetcher = [ '/bin/uclient-fetch', '-q', '-T', '2', '-O', '-', url ];
	else if (stat(`${c.root}/usr/bin/wget`))
		fetcher = [ '/usr/bin/wget', '-q', '-T', '2', '-O', '-', url ];
	if (!fetcher)
		return [];
	let raw = c.run(fetcher);
	return parse_stats_html(raw);
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]tinyproxy`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'tinyproxy' })?.tinyproxy;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let port = read_port(c);
	let job = job_status(c, 'tinyproxy');
	delete job.log;

	let stats = [];
	if (installed && running && !job.running)
		stats = fetch_stats(c, port);

	return { installed, enabled, running, pid, port, stats, job };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'tinyproxy', [ INIT, action ]);
}

export { status, service, parse_stats_html };
