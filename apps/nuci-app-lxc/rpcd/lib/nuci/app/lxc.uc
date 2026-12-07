// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lstat, open, mkdir, mkdtemp, rename, unlink, rmdir } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const TOOL = '/usr/libexec/nuci/lxc-job';
const STATES = ['STOPPED', 'STARTING', 'RUNNING', 'STOPPING', 'ABORTING', 'FREEZING', 'FROZEN', 'THAWED'];
const ACTION_STATES = {
	start: ['STOPPED'],
	stop: ['RUNNING', 'FROZEN'],
	reboot: ['RUNNING'],
	freeze: ['RUNNING'],
	unfreeze: ['FROZEN'],
	destroy: ['STOPPED'],
};

function name_ok(name) {
	return type(name) == 'string' && match(name, /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/) != null;
}

function image_part(value) {
	return type(value) == 'string' && match(value, /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/) != null;
}

function server_ok(value) {
	if (type(value) != 'string' || length(value) > 255 ||
	    !match(value, /^[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?(\/[A-Za-z0-9_.-]+)*$/))
		return false;
	for (let part in split(value, '/'))
		if (part == '.' || part == '..')
			return false;
	return true;
}

function settings(ctx) {
	let section = {};
	let found = false;
	context(ctx).uci?.foreach('lxc', 'lxc', row => {
		if (!found) {
			section = row;
			found = true;
		}
	});
	let url = section.url ?? 'images.linuxcontainers.org';
	let min_space = section.min_space ?? '100000';
	let min_temp = section.min_temp ?? '100000';
	function threshold(value) {
		return type(value) == 'string' && match(value, /^[0-9]{5,10}$/) &&
			+value >= 50000 && +value <= 2147483647;
	}
	return { url, min_space: +min_space, min_temp: +min_temp,
		valid: server_ok(url) && !!threshold(min_space) && !!threshold(min_temp) };
}

function command(ctx, argv) {
	return context(ctx).run(['/usr/bin/timeout', '-k', '1', '3', ...argv]);
}

function storage(ctx, mode) {
	let output = command(ctx, ['/usr/bin/lxc-config', 'lxc.lxcpath']);
	if (!output) return null;
	let path = trim(output);
	if (!match(path, /^\/[A-Za-z0-9_.\/-]{1,200}$/)) return null;
	let parent = '';
	for (let part in split(substr(path, 1), '/')) {
		if (!part || part == '.' || part == '..') return null;
		parent += '/' + part;
		let full = context(ctx).root + parent;
		let info = lstat(full);
		if (!info && mode == 'prospective') continue;
		if (!info && mode == 'create') {
			mkdir(full, 448);
			info = lstat(full);
		}
		if (info?.type != 'directory') return null;
	}
	return path;
}

function containers(output) {
	let out = [];
	for (let line in split(substr(output ?? '', 0, 65536), '\n')) {
		let fields = split(trim(line), /[[:space:]]+/);
		if (length(fields) != 2 || !name_ok(fields[0]) || index(STATES, fields[1]) < 0)
			continue;
		push(out, { name: fields[0], state: fields[1] });
		if (length(out) >= 128) break;
	}
	return out;
}

function list(ctx) {
	return containers(command(ctx, ['/usr/bin/lxc-ls', '-f', '-F', 'NAME,STATE']));
}

function state(ctx, name) {
	let raw = command(ctx, ['/usr/bin/lxc-info', '-n', name, '-sH']);
	let normalized = trim(raw ?? '');
	return index(STATES, normalized) >= 0 ? normalized : null;
}

function action(ctx, name, verb) {
	if (!name_ok(name) || index(keys(ACTION_STATES), verb) < 0) return STATUS.INVALID_ARGUMENT;
	return start(ctx, 'lxc', [TOOL, verb, name]);
}

function create(ctx, args) {
	if (!name_ok(args.name) || !image_part(args.distribution) ||
	    !image_part(args.release) || !image_part(args.variant))
		return STATUS.INVALID_ARGUMENT;
	if (!settings(ctx).valid) return STATUS.INVALID_ARGUMENT;
	return start(ctx, 'lxc', [TOOL, 'create', args.name, args.distribution, args.release, args.variant]);
}

function config_path(ctx, name) {
	let path = storage(ctx);
	if (!path) return null;
	path = context(ctx).root + path + '/' + name;
	if (lstat(path)?.type != 'directory') return null;
	path += '/config';
	let info = lstat(path);
	return info?.type == 'file' && info.uid == (context(ctx).root ? lstat(context(ctx).root)?.uid : 0) && info.nlink == 1 ? path : null;
}

function config_get(ctx, name) {
	if (!name_ok(name)) return STATUS.INVALID_ARGUMENT;
	let path = config_path(ctx, name);
	if (!path) return STATUS.NOT_FOUND;
	let fd = open(path, 're');
	if (!fd) return STATUS.UNKNOWN_ERROR;
	let text = fd.read(8193) ?? '';
	fd.close();
	if (length(text) > 8192 || index(text, '\u0000') >= 0) return STATUS.NOT_SUPPORTED;
	return { text, revision: b64enc(text) };
}

function config_set(ctx, name, text, revision) {
	if (type(text) != 'string' || !length(text) || length(text) > 8192 ||
	    index(text, '\u0000') >= 0 || !name_ok(name)) return STATUS.INVALID_ARGUMENT;
	if (job_status(ctx, 'lxc').running || state(ctx, name) != 'STOPPED')
		return STATUS.PERMISSION_DENIED;
	let previous = config_get(ctx, name);
	if (type(previous) == 'int') return previous;
	if (previous.revision != revision) return STATUS.INVALID_ARGUMENT;
	let path = config_path(ctx, name);
	if (!path) return STATUS.NOT_FOUND;
	let stage = mkdtemp(path + '.nuci-XXXXXX');
	if (!stage) return STATUS.UNKNOWN_ERROR;
	let tmp = stage + '/config';
	let fd = open(tmp, 'wxe', 384);
	if (!fd) {
		rmdir(stage);
		return STATUS.UNKNOWN_ERROR;
	}
	let written = fd.write(text) == length(text);
	let closed = fd.close();
	let saved = written && closed && rename(tmp, path);
	if (!saved) unlink(tmp);
	rmdir(stage);
	if (!saved) return STATUS.UNKNOWN_ERROR;
	return { text, revision: b64enc(text) };
}

function status(ctx) {
	let job = job_status(ctx, 'lxc');
	delete job.log;
	delete job.command;
	return { containers: list(ctx), storage: storage(ctx, 'prospective'), settings_valid: settings(ctx).valid, job };
}

export { ACTION_STATES, name_ok, image_part, server_ok, settings, storage, state, containers,
	action, create, config_get, config_set, status };
