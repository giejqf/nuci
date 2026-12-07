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
			force_https: c.uci?.get('openlist', 'config', 'listen_force_https') == '1',
		},
		enabled: length(glob(`${c.root}/etc/rc.d/S*openlist`) ?? []) > 0,
		running,
		job: job_status(c, 'openlist'),
	};
}

function service(ctx, action) {
	// Check before indexing, including inherited object names.
	if (type(action) != 'string' || index([ 'start', 'stop', 'restart', 'enable', 'disable' ], action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'openlist', ACTIONS[action]);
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
	return { exists: true, text, truncated: size > limit };
}

export { status, service, log };
