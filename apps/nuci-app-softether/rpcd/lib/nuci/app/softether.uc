// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/softethervpnclient';
const DAEMON = '/usr/libexec/softethervpn/vpnclient';
const VPNCMD = '/usr/bin/vpncmd';
// Commands for one vpncmd run: starting it takes most of the time.
const QUERY = '/usr/share/nuci/softether-status.txt';
const NIC_RE = /^[A-Za-z0-9_-]+$/s;
const NIC_LENGTH = 31;
// The network device is vpn_NAME, cut to the kernel's 15 characters.
const NEW_NIC_LENGTH = 11;
// vpncmd joins its arguments to one line and splits that again.
const ACCOUNT_RE = /^[^\/"\\[:cntrl:]][^"\\[:cntrl:]]*$/s;
const ACCOUNT_LENGTH = 255;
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
		let line = replace(raw_line, /\r$/s, '');
		if (line == '')
			continue;
		if (!seen_header) {
			if (index(line, header_prefix) == 0)
				seen_header = true;
			continue;
		}
		// The end of this command's output.
		if (index(line, 'Error occurred.') == 0 || index(line, 'VPN Client>') == 0)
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
			nic: row[4]
		});
		if (length(out) >= MAX_ACCOUNTS)
			break;
	}
	return out;
}

function parse_details(raw) {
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

// Every vpncmd call takes up to a second. `ctx.exec(argv, done)` runs it
// without holding up rpcd; its return value is the pending reply.
function vpncmd(ctx, args, done) {
	return ctx.exec([ VPNCMD, 'localhost', '/client', '/csv', ...args ], (text) =>
		done(type(text) == 'string' ? text : ''));
}

function status(ctx, reply) {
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

	let out = { installed, enabled, running, pid, nics: [], accounts: [], answered: false, job };
	if (!installed || !running || job.running)
		return out;

	return vpncmd(ctx, [ `/in:${QUERY}` ], (text) => {
		out.nics = parse_nics(text);
		out.accounts = parse_accounts(text);
		out.answered = index(text, 'VPN Connection Setting Name,') >= 0;
		return reply(out);
	});
}

// The error code vpncmd reports, 0 for success.
function result(text) {
	let m = match(text, /Error occurred\. \(Error code: ([0-9]{1,5})\)/s);
	return m ? +m[1] : index(text, 'Connected to VPN Client') < 0 ? 1 : 0;
}

function account(ctx, name, reply) {
	if (type(name) != 'string' || length(name) > ACCOUNT_LENGTH || !match(name, ACCOUNT_RE))
		return STATUS.INVALID_ARGUMENT;
	return vpncmd(ctx, [ '/cmd:accountstatusget', name ], (text) =>
		reply({ name, details: parse_details(text), code: result(text) }));
}

function nic_create(ctx, name, reply) {
	if (type(name) != 'string' || length(name) > NEW_NIC_LENGTH || !match(name, NIC_RE))
		return STATUS.INVALID_ARGUMENT;
	return vpncmd(ctx, [ '/cmd:niccreate', name ], (text) => reply({ name, code: result(text) }));
}

function nic_delete(ctx, name, reply) {
	if (type(name) != 'string' || length(name) > NIC_LENGTH || !match(name, NIC_RE))
		return STATUS.INVALID_ARGUMENT;
	return vpncmd(ctx, [ '/cmd:nicdelete', name ], (text) => reply({ name, code: result(text) }));
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'softether', [ INIT, action ]);
}

export { status, account, nic_create, nic_delete, service, parse_nics, parse_accounts, parse_details };
