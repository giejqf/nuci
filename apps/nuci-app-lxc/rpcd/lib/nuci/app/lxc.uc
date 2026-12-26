// SPDX-License-Identifier: Apache-2.0
'use strict';

import { lstat, open, mkdir, mkdtemp, rename, unlink, rmdir } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status, JOBS } from 'nuci.job';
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
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/s;
const BUILD = /^[0-9]{8}_[0-9]{2}:[0-9]{2}$/s;
const BLANKS = /[[:space:]]+/s;
const MAX_CATALOG = 262144;
const MAX_IMAGES = 1024;

// A regex literal is compiled wherever it is evaluated, and one with {0,62}
// takes 60 ms on a fast router: lengths are compared instead.
function name_ok(name) {
	return type(name) == 'string' && length(name) <= 63 && match(name, NAME) != null;
}

function server_ok(value) {
	if (type(value) != 'string' || length(value) > 255 ||
	    !match(value, /^[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]{1,5})?(\/[A-Za-z0-9_.-]+)*$/s))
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
		return type(value) == 'string' && length(value) >= 5 && length(value) <= 10 && match(value, /^[0-9]+$/s) &&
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
	if (length(path) > 201 || !match(path, /^\/[A-Za-z0-9_.\/-]+$/s)) return null;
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
		let fields = split(trim(line), BLANKS);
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
	if (!name_ok(args.name) || !name_ok(args.distribution) ||
	    !name_ok(args.release) || !name_ok(args.variant))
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

// The table that lxc-download prints: DIST RELEASE ARCH VARIANT BUILD.
function images(text) {
	let out = [], seen = {};
	for (let line in split(text ?? '', '\n')) {
		let cols = split(trim(line), BLANKS);
		if (length(cols) != 5 || !match(cols[4], BUILD))
			continue;
		let image = { distribution: cols[0], release: cols[1], variant: cols[3] };
		let key = join('/', [cols[0], cols[1], cols[3]]);
		if (seen[key] || !name_ok(cols[0]) || !name_ok(cols[1]) || !name_ok(cols[3]))
			continue;
		seen[key] = true;
		push(out, image);
		if (length(out) >= MAX_IMAGES) break;
	}
	return out;
}

// The log in a job status is only its end, too short for the whole catalog.
function catalog(ctx) {
	let job = job_status(ctx, 'lxc-catalog');
	delete job.command;
	if (!job.rc) delete job.log;
	let fd = job.rc === 0 ? open(`${context(ctx).root}${JOBS}/lxc-catalog/log`, 're') : null;
	job.images = images(fd?.read(MAX_CATALOG));
	fd?.close();
	return job;
}

function details(ctx) {
	return { job: job_status(ctx, 'lxc'), catalog: catalog(ctx) };
}

function status(ctx) {
	let job = job_status(ctx, 'lxc');
	delete job.log;
	delete job.command;
	return { containers: list(ctx), storage: storage(ctx, 'prospective'), settings_valid: settings(ctx).valid, job };
}

export { ACTION_STATES, name_ok, server_ok, settings, storage, state, containers,
	images, action, create, config_get, config_set, details, status };
