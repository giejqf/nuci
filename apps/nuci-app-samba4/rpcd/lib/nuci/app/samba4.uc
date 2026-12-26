// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, glob, lstat, readfile, rename, stat, unlink, writefile } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/samba4';
const SMBD = '/usr/sbin/smbd';
const TEMPLATE_PATH = '/etc/samba/smb.conf.template';
const SMB_CONF = '/etc/samba/smb.conf';
const MAX_TEMPLATE_BYTES = 65536;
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

function first_line(raw) {
	if (type(raw) != 'string')
		return null;
	let s = trim(raw);
	if (length(s) == 0)
		return null;
	let nl = index(s, '\n');
	return nl >= 0 ? trim(substr(s, 0, nl)) : s;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${SMBD}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]samba4`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'samba4' })?.samba4;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let version = installed ? first_line(c.run([ SMBD, '-V' ])) : null;
	let conf_st = lstat(`${c.root}${SMB_CONF}`);
	let custom_smb_conf = !!(conf_st && conf_st.type == 'file');
	let job = job_status(c, 'samba4');
	delete job.log;
	return {
		installed,
		enabled,
		running,
		pid,
		version,
		has_nmbd: !!stat(`${c.root}/usr/sbin/nmbd`),
		has_ad_dc: !!stat(`${c.root}/usr/sbin/samba`),
		has_winbind: !!stat(`${c.root}/usr/sbin/winbindd`),
		custom_smb_conf,
		networks: list_networks(c),
		job
	};
}

function template(ctx) {
	let c = context(ctx);
	let full = `${c.root}${TEMPLATE_PATH}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return STATUS.NOT_FOUND;
	let raw = readfile(full, MAX_TEMPLATE_BYTES + 1);
	if (raw == null)
		return STATUS.NOT_FOUND;
	let truncated = length(raw) > MAX_TEMPLATE_BYTES;
	return {
		path: TEMPLATE_PATH,
		content: truncated ? substr(raw, 0, MAX_TEMPLATE_BYTES) : raw,
		size: st.size,
		truncated
	};
}

function write_template(ctx, content) {
	if (type(content) != 'string')
		return STATUS.INVALID_ARGUMENT;
	if (length(content) == 0 || length(content) > MAX_TEMPLATE_BYTES || index(content, '\0') >= 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let target = `${c.root}${TEMPLATE_PATH}`;
	let st = lstat(target);
	if (st && st.type != 'file')
		return STATUS.PERMISSION_DENIED;
	let normalized = replace(trim(content), /\r\n/gs, '\n') + '\n';
	if (length(normalized) > MAX_TEMPLATE_BYTES)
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
	return start(context(ctx), 'samba4', [ INIT, action ]);
}

export { status, template, write_template, service };
