// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-tor: state of the Tor daemon, the addresses of its onion services
// and the editor of /etc/tor/torrc_custom.

'use strict';

import { glob, lsdir, lstat, open, readfile, rename, stat, unlink } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const HELPER = '/usr/libexec/nuci/tor-service';
const TOR_DIR = '/etc/tor';
const CUSTOM_PATH = '/etc/tor/torrc_custom';
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];
const SAFE_NAME_RE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/s;
const ONION_RE = /^[a-z2-7]+\.onion$/s;
// /ubus refuses requests over 64 KiB, and the text grows when it is encoded.
const MAX_BYTES = 32768;
const MAX_SERVICES = 64;
const MAX_MESSAGES = 4;

// A path from uci, or the fallback that the init scripts use.
function config_path(c, config, section, option, fallback) {
	let v = c.uci?.get(config, section, option);

	return (type(v) == 'string' && match(v, /^\/[^\n]*$/s) && index(v, '..') < 0) ? v : fallback;
}

function list_onion_services(c) {
	let dir = c.root + config_path(c, 'tor-hs', 'common', 'HSDir', '/etc/tor/hidden_service');

	if (lstat(dir)?.type != 'directory')
		return [];

	let out = [];

	for (let name in sort(lsdir(dir) ?? [])) {
		if (length(out) >= MAX_SERVICES)
			break;

		let file = `${dir}/${name}/hostname`;

		if (!match(name, SAFE_NAME_RE) || lstat(file)?.type != 'file')
			continue;

		let hostname = trim(readfile(file, 256) ?? '');

		if (match(hostname, ONION_RE))
			push(out, { name, hostname });
	}

	return out;
}

function newer(c, path, than) {
	let a = stat(c.root + path)?.mtime, b = stat(c.root + than)?.mtime;

	return a != null && b != null && a > b;
}

// Seconds since Tor was started, or null. Not from the job: procd also starts
// Tor again by itself, after a configuration that it refused as well.
function age(c, pid) {
	let fields = match(readfile(`${c.root}/proc/${pid}/stat`) ?? '', /^[^)]*\) (.*)$/s);
	let uptime = split(readfile(`${c.root}/proc/uptime`) ?? '', ' ')[0];

	// starttime is field 22, in 1/100 s; the third is the first one after the name.
	return (fields && uptime) ? max(0, +uptime - +split(fields[1], ' ')[19] / 100) : null;
}

// Neither Tor nor tor-hs follows configuration changes. The init scripts turn
// uci into files when they start: true while such a file is older than its
// source. Tor itself reads the custom file.
function restart_needed(c, seconds) {
	let torrc = config_path(c, 'tor', 'conf', 'generated', '/tmp/torrc');
	let onions = config_path(c, 'tor-hs', 'common', 'GenConf', '/var/run/tor/torrc_generated');
	let includes = c.uci?.get('tor', 'conf', 'tail_include') ?? [];

	if (newer(c, '/etc/config/tor', torrc) || newer(c, '/etc/config/tor-hs', onions))
		return true;

	if (index(includes, CUSTOM_PATH) < 0)
		return false;

	// File times and time() are whole seconds: a file saved right before the
	// start must not look newer than Tor.
	return seconds == null ? newer(c, CUSTOM_PATH, torrc)
		: (stat(c.root + CUSTOM_PATH)?.mtime ?? 0) > time() - seconds + 1;
}

// Why Tor refused its configuration, from the log of a failed job:
// "Dec 25 05:16:15.659 [warn] Unknown option 'FooBar'.  Failing."
function messages(job) {
	let out = [];

	if (job.running || !job.rc)
		return out;

	for (let line in split(job.log ?? '', '\n')) {
		let m = match(line, /\[(warn|err)\] (.*)$/s);

		if (m && index(m[2], 'Reading config failed') != 0 && length(out) < MAX_MESSAGES)
			push(out, substr(m[2], 0, 300));
	}

	return out;
}

function status(ctx) {
	let c = context(ctx);
	let instances = c.ubus?.call('service', 'list', { name: 'tor' })?.tor?.instances;
	let instance = null;

	for (let name, i in instances ?? {})
		instance ??= i;

	let running = !!instance?.running;
	let job = job_status(c, 'tor');
	let pid = (running && type(instance.pid) == 'int') ? instance.pid : null;
	let seconds = pid ? age(c, pid) : null;
	// A Tor that has been running for a moment accepted its configuration.
	let errors = (seconds != null && seconds >= 3) ? [] : messages(job);

	delete job.log;

	return {
		installed: stat(`${c.root}/etc/init.d/tor`) != null && stat(`${c.root}/usr/sbin/tor`) != null,
		// tor-hs starts Tor too, see the helper.
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]tor`,
			`${c.root}/etc/rc.d/S[0-9][0-9]tor-hs`) ?? []) > 0,
		running,
		pid,
		exit_code: (!running && type(instance?.exit_code) == 'int') ? instance.exit_code : null,
		restart_needed: running && restart_needed(c, seconds),
		onion_services: list_onion_services(c),
		errors,
		job,
	};
}

// The custom file, or a ubus status when it is not a regular file.
function custom_stat(c) {
	if (lstat(c.root + TOR_DIR)?.type != 'directory')
		return STATUS.PERMISSION_DENIED;

	let st = lstat(c.root + CUSTOM_PATH);

	return (st && st.type != 'file') ? STATUS.PERMISSION_DENIED : st;
}

function get_custom(ctx) {
	let c = context(ctx);
	let st = custom_stat(c);

	if (type(st) == 'int')
		return st;

	// Never hand out a part of the file: saving it would drop the rest.
	let too_large = !!st && st.size > MAX_BYTES;

	return {
		path: CUSTOM_PATH,
		content: (st && !too_large) ? readfile(c.root + CUSTOM_PATH) ?? '' : '',
		exists: !!st,
		too_large,
	};
}

function write_custom(ctx, content) {
	if (type(content) != 'string' || index(content, '\u0000') >= 0)
		return STATUS.INVALID_ARGUMENT;

	let text = replace(content, /\r\n/gs, '\n');

	// Without a final newline the last line would run into what follows it.
	if (length(text) && substr(text, -1) != '\n')
		text += '\n';

	if (length(text) > MAX_BYTES)
		return STATUS.INVALID_ARGUMENT;

	let c = context(ctx);
	let st = custom_stat(c);

	if (type(st) == 'int')
		return st;

	if (st && st.size > MAX_BYTES)
		return STATUS.PERMISSION_DENIED;

	// The file may hold a control password: readable by root only.
	let path = c.root + CUSTOM_PATH, tmp = `${path}.nuci.tmp`;

	unlink(tmp);

	let fh = open(tmp, 'wx', 0o600);
	let written = fh?.write(text);

	fh?.close();

	if (written != length(text) || !rename(tmp, path)) {
		unlink(tmp);
		return STATUS.UNKNOWN_ERROR;
	}

	return { ok: true, path: CUSTOM_PATH, bytes: length(text) };
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;

	return start(context(ctx), 'tor', [ HELPER, action ]);
}

export { status, get_custom, write_custom, service };
