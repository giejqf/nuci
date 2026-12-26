// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, open, lstat } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const INIT = '/etc/init.d/openlist';
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ],
};

// Like config_get_bool in the stock init script.
function on(c, option) {
	return c.uci?.get('openlist', 'config', option) in [ '1', 'on', 'true', 'yes', 'enabled' ];
}

function status(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'openlist' })?.openlist;
	let running = false;
	for (let name, instance in svc?.instances ?? {})
		if (instance.running)
			running = true;
	return {
		listener: {
			http: c.uci?.get('openlist', 'config', 'listen_http_port') || '5244',
			https: c.uci?.get('openlist', 'config', 'listen_https_port') || '-1',
			force_https: on(c, 'listen_force_https'),
		},
		// Two digits: the app's own S99nuci-openlist is not the service.
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]openlist`) ?? []) > 0,
		// The stock init script starts nothing while this option is off.
		allowed: on(c, 'enabled'),
		running,
		job: job_status(c, 'openlist'),
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || !(action in keys(ACTIONS)))
		return STATUS.INVALID_ARGUMENT;

	return start(context(ctx), 'openlist', ACTIONS[action]);
}

// OpenList 4.2.7 creates no administrator by itself: the first visitor of its
// web interface does. Ask the running server over a local connection.
function setup(ctx) {
	let c = context(ctx);
	let get = (option, dflt) => c.uci?.get('openlist', 'config', option) || dflt;
	let secure = get('listen_http_port', '5244') == '-1';
	let port = secure ? get('listen_https_port', '-1') : get('listen_http_port', '5244');
	let address = get('listen_addr', '0.0.0.0');
	let unknown = { initialized: null };

	if (!match(port, /^[0-9]{1,5}$/s) || !iptoarr(address))
		return unknown;

	if (address == '0.0.0.0')
		address = '127.0.0.1';
	else if (address == '::')
		address = '::1';

	if (index(address, ':') >= 0)
		address = `[${address}]`;

	let out = c.run([
		'/bin/uclient-fetch', '-q', '-T', '2', '--no-check-certificate', '-O', '-',
		`${secure ? 'https' : 'http'}://${address}:${port}/api/public/init_status`
	], 4096);
	let initialized;

	try {
		initialized = json(out)?.data?.initialized;
	}
	catch (e) {}

	return (type(initialized) == 'bool') ? { initialized } : unknown;
}

// A fixed path and a bounded tail: never read the generated config (JWT/DB secrets).
function log(ctx) {
	let c = context(ctx);
	let path = c.root + '/var/run/openlist/log/openlist.log';
	if (lstat(path)?.type != 'file') return { exists: false, text: '', truncated: false };
	let f = open(path, 'r');
	if (!f) return { exists: false, text: '', truncated: false };
	if (!f.seek(0, 2)) { f.close(); return STATUS.UNKNOWN_ERROR; }
	let size = f.tell();
	if (size == null || size < 0) { f.close(); return STATUS.UNKNOWN_ERROR; }
	let limit = 65536;
	f.seek(max(0, size - limit));
	let text = f.read(limit) ?? '';
	f.close();
	// OpenList colours its log levels for a terminal.
	return { exists: true, text: replace(text, /\x1b\[[0-9;]*m/gs, ''), truncated: size > limit };
}

export { status, setup, service, log };
