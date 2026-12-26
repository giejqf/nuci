// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, glob, lstat, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/qosify';
const DAEMON = '/usr/sbin/qosify';
const RULES_PATH = '/etc/qosify/00-defaults.conf';
const MAX_RULES_BYTES = 65536;
const MAX_ENTRIES = 256;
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

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let svc = c.ubus?.call('service', 'list', { name: 'qosify' })?.qosify;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'qosify');
	delete job.log;
	let qosify_status = null;
	let stats = null;
	let entries = [];
	if (running && !job?.running) {
		qosify_status = c.ubus?.call('qosify', 'status', {}) ?? null;
		if (qosify_status != null) {
			stats = c.ubus?.call('qosify', 'get_stats', {}) ?? null;
			let dumped = c.ubus?.call('qosify', 'dump', {});
			if (type(dumped?.entries) == 'array') {
				for (let e in dumped.entries) {
					if (length(entries) >= MAX_ENTRIES)
						break;
					push(entries, {
						type: '' + (e?.type ?? ''),
						addr: '' + (e?.addr ?? ''),
						dscp: '' + (e?.dscp ?? ''),
						file: !!e?.file,
						user: !!e?.user
					});
				}
			}
		}
	}
	return {
		installed,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]qosify`) ?? []) > 0,
		running,
		pid,
		qosify_status,
		stats,
		entries,
		networks: list_networks(c),
		job
	};
}

function rules(ctx) {
	let c = context(ctx);
	let full = `${c.root}${RULES_PATH}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return STATUS.NOT_FOUND;
	let raw = readfile(full, MAX_RULES_BYTES + 1);
	if (raw == null)
		return STATUS.NOT_FOUND;
	let truncated = length(raw) > MAX_RULES_BYTES;
	return {
		path: RULES_PATH,
		content: truncated ? substr(raw, 0, MAX_RULES_BYTES) : raw,
		size: st.size,
		truncated
	};
}

function write_rules(ctx, content) {
	if (type(content) != 'string')
		return STATUS.INVALID_ARGUMENT;
	if (length(content) > MAX_RULES_BYTES || index(content, '\0') >= 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let target = `${c.root}${RULES_PATH}`;
	let st = lstat(target);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	// The caller has only seen the start of a larger file: do not cut off the rest.
	if (st && st.size > MAX_RULES_BYTES)
		return STATUS.NOT_SUPPORTED;
	let normalized = length(trim(content)) > 0 ? replace(trim(content), /\r\n/gs, '\n') + '\n' : '';
	if (length(normalized) > MAX_RULES_BYTES)
		return STATUS.INVALID_ARGUMENT;
	let tmp = `${target}.nuci.tmp`;
	if (!writefile(tmp, normalized))
		return STATUS.UNKNOWN_ERROR;
	chmod(tmp, 0o644);
	if (!rename(tmp, target)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}
	return { ok: true, size: length(normalized) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'qosify', [ INIT, action ]);
}

export { status, rules, write_rules, service };
