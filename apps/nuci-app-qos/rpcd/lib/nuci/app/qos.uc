// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/qos';
const START_BIN = '/usr/bin/qos-start';
const LEASES_PATH = '/tmp/dhcp.leases';
const MAX_LEASES_BYTES = 65536;
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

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

function list_hosts(c) {
	let out = [];
	let seen = {};
	let full = `${c.root}${LEASES_PATH}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return out;
	let raw = readfile(full, MAX_LEASES_BYTES);
	if (type(raw) != 'string')
		return out;
	for (let line in split(raw, '\n')) {
		let cols = filter(split(trim(line), /[ \t]+/), (p) => length(p) > 0);
		if (length(cols) >= 4 && !seen[cols[2]]) {
			seen[cols[2]] = true;
			push(out, {
				ip: cols[2],
				mac: cols[1],
				hostname: cols[3] == '*' ? '' : cols[3]
			});
		}
	}
	return out;
}

function active_qdiscs(c) {
	let raw = c.run([ '/usr/sbin/tc', 'qdisc', 'show' ]);
	if (type(raw) != 'string' || length(trim(raw)) == 0)
		return [];
	let out = [];
	for (let line in split(raw, '\n')) {
		let s = trim(line);
		if (length(s) == 0)
			continue;
		if (index(s, 'hfsc') >= 0 || index(s, 'htb') >= 0 || index(s, 'fq_codel') >= 0 || index(s, 'ifb') >= 0)
			push(out, s);
		if (length(out) >= 32)
			break;
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && (stat(`${c.root}${START_BIN}`) || stat(`${c.root}/usr/lib/qos/generate.sh`)));
	let qdiscs = active_qdiscs(c);
	let job = job_status(c, 'qos');
	delete job.log;
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]qos`) ?? []) > 0,
		active_qdiscs: qdiscs,
		networks: list_networks(c),
		hosts: list_hosts(c),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	let argv = action == 'stop' ? [ '/usr/bin/qos-stop' ] : [ INIT, action ];
	return start(context(ctx), 'qos', argv);
}

export { status, service };
