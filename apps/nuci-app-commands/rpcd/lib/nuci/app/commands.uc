// SPDX-License-Identifier: Apache-2.0
'use strict';

import { stat, open } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

function id_ok(v) {
	return type(v) == 'string' && length(v) <= 24 && match(v, /^[a-z][a-z0-9_]*$/s) != null;
}

function args_ok(v) {
	if (type(v) != 'array' || length(v) > 32)
		return false;
	let total = 0;
	for (let a in v) {
		if (type(a) != 'string' || length(a) > 2048 || index(a, '\u0000') >= 0 || match(a, /[\r\n]/s))
			return false;
		total += length(a);
	}
	return total <= 8192;
}

function path_ok(p) {
	return type(p) == 'string' && length(p) <= 512 &&
		match(p, /^\/(bin|sbin|usr\/bin|usr\/sbin|usr\/libexec|etc\/nuci\/commands)\/[A-Za-z0-9_./+-]+$/s) != null &&
		index(split(p, '/'), '..') < 0 && index(split(p, '/'), '.') < 0;
}

function executable(ctx, p) {
	if (!path_ok(p))
		return false;
	// Tests inject metadata because the sandbox remaps host root's UID.
	let s = (ctx?.file_stat ?? stat)(context(ctx).root + p);
	return s?.type == 'file' && s.uid == 0 && s.perm?.user_exec &&
		!s.perm.group_write && !s.perm.other_write;
}

function definition(ctx, id) {
	if (!id_ok(id))
		return null;
	let c = context(ctx), s = null;
	c.uci?.foreach('nuci_commands', 'command', v => {
		if (v['.name'] == id)
			s = v;
	});
	if (!s || !executable(ctx, s.executable) || !args_ok(s.args ?? []) ||
		type(s.timeout ?? '30') != 'string' ||
		(s.param != null && index(['0', '1'], s.param) < 0) ||
		!match(s.timeout ?? '30', /^[0-9]{1,3}$/s) ||
		+(s.timeout ?? 30) < 1 || +(s.timeout ?? 30) > 300)
		return null;
	return s;
}

function job_name(id) {
	return 'commands-' + replace(id, '_', '-');
}

function status(ctx, id) {
	if (!id_ok(id))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx), j = job_status(c, job_name(id)), out = '';
	let f = open(c.root + '/tmp/nuci-jobs/' + job_name(id) + '/log', 'r');
	if (f) {
		out = f.read(65537) ?? '';
		f.close();
	}
	return {
		id, running: j.running, started: j.started, finished: j.finished, rc: j.rc,
		output: substr(out, 0, 65536), truncated: length(out) >= 65536,
	};
}

function run(ctx, id, args) {
	if (!id_ok(id) || !args_ok(args))
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx), d = definition(ctx, id);
	if (!d)
		return STATUS.INVALID_ARGUMENT;
	if (length(args) && d.param != '1')
		return STATUS.PERMISSION_DENIED;
	let argv = [...(d.args ?? []), ...args];
	if (!args_ok(argv))
		return STATUS.INVALID_ARGUMENT;
	let r = start(c, job_name(id), [
		'/usr/libexec/nuci/command', d.timeout ?? '30', d.executable, ...argv,
	]);
	return type(r) == 'int' ? r : status(c, id);
}

export { id_ok, args_ok, path_ok, executable, definition, status, run };
