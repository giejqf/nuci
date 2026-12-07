// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/softethervpnclient';
const DAEMON = '/usr/libexec/softethervpn/vpnclient';
const VPNCMD = '/usr/bin/vpncmd';
const NIC_RE = /^[A-Za-z0-9_-]{1,31}$/;
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];
const MAX_ACCOUNTS = 32;
const MAX_DETAILS = 64;

function parse_csv_line(line) {
	let fields = [];
	let cur = '';
	let in_quotes = false;
	let n = length(line);
	for (let i = 0; i < n; i++) {
		let ch = substr(line, i, 1);
		if (in_quotes) {
			if (ch == '"') {
				if (i + 1 < n && substr(line, i + 1, 1) == '"') {
					cur += '"';
					i++;
				} else {
					in_quotes = false;
				}
			} else {
				cur += ch;
			}
		} else if (ch == '"') {
			in_quotes = true;
		} else if (ch == ',') {
			push(fields, cur);
			cur = '';
		} else {
			cur += ch;
		}
	}
	push(fields, cur);
	return fields;
}

function csv_rows(raw, header_prefix) {
	if (type(raw) != 'string')
		return [];
	let rows = [];
	let seen_header = false;
	for (let raw_line in split(raw, '\n')) {
		let line = replace(raw_line, /\r$/, '');
		if (line == '')
			continue;
		if (!seen_header) {
			if (index(line, header_prefix) == 0)
				seen_header = true;
			continue;
		}
		if (index(line, 'Error occurred.') == 0)
			break;
		push(rows, parse_csv_line(line));
	}
	return rows;
}

function parse_nics(raw) {
	let out = [];
	for (let row in csv_rows(raw, 'Virtual Network Adapter Name,')) {
		if (length(row) < 4 || !row[0])
			continue;
		push(out, {
			name: row[0],
			status: row[1],
			mac: row[2],
			version: row[3]
		});
	}
	return out;
}

function parse_accounts(raw) {
	let out = [];
	for (let row in csv_rows(raw, 'VPN Connection Setting Name,')) {
		if (length(row) < 5 || !row[0])
			continue;
		push(out, {
			name: row[0],
			status: row[1],
			server: row[2],
			hub: row[3],
			nic: row[4],
			details: []
		});
		if (length(out) >= MAX_ACCOUNTS)
			break;
	}
	return out;
}

function parse_account_details(raw) {
	let out = [];
	for (let row in csv_rows(raw, 'Item,Value')) {
		if (length(row) < 2 || !row[0])
			continue;
		push(out, { key: row[0], value: row[1] });
		if (length(out) >= MAX_DETAILS)
			break;
	}
	return out;
}

function run_vpncmd(c, args) {
	let cmd = [ VPNCMD, 'localhost', '/client', '/csv' ];
	for (let a in args)
		push(cmd, a);
	return c.run(cmd);
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`) && stat(`${c.root}${VPNCMD}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]softethervpnclient`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'softethervpnclient' })?.softethervpnclient;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'softether');
	delete job.log;

	let nics = [];
	let accounts = [];
	if (installed && running && !job.running) {
		let nic_out = run_vpncmd(c, [ '/cmd:niclist' ]);
		if (type(nic_out) == 'string')
			nics = parse_nics(nic_out);

		let acc_out = run_vpncmd(c, [ '/cmd:accountlist' ]);
		if (type(acc_out) == 'string') {
			accounts = parse_accounts(acc_out);
			for (let acc in accounts) {
				if (lc(acc.status) == 'offline')
					continue;
				let st_out = run_vpncmd(c, [ '/cmd:accountstatusget', acc.name ]);
				if (type(st_out) == 'string')
					acc.details = parse_account_details(st_out);
			}
		}
	}

	return { installed, enabled, running, pid, nics, accounts, job };
}

function nic_create(ctx, name) {
	if (type(name) != 'string' || !match(name, NIC_RE))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let out = run_vpncmd(c, [ '/cmd:niccreate', name ]);
	if (type(out) != 'string' || index(out, 'Error occurred.') >= 0)
		return { ok: false, name, error: trim(out || 'vpncmd niccreate failed') };
	return { ok: true, name };
}

function nic_delete(ctx, name) {
	if (type(name) != 'string' || !match(name, NIC_RE))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let out = run_vpncmd(c, [ '/cmd:nicdelete', name ]);
	if (type(out) != 'string' || index(out, 'Error occurred.') >= 0)
		return { ok: false, name, error: trim(out || 'vpncmd nicdelete failed') };
	return { ok: true, name };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'softether', [ INIT, action ]);
}

export { status, nic_create, nic_delete, service, parse_nics, parse_accounts, parse_account_details };
