// SPDX-License-Identifier: Apache-2.0
'use strict';

import { access, glob, open } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const INIT = '/etc/init.d/adguardhome';
const CONFIG = '/etc/adguardhome/adguardhome.yaml';
const SETUP_PORT = 3000;
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ],
};

// Where its web interface listens. Only `http.address` leaves this function:
// the file also holds the password hashes. Without the file AdGuard Home
// serves its setup assistant on port 3000.
function web(c) {
	let path = c.uci?.get('adguardhome', 'config', 'config_file');
	if (type(path) != 'string' || substr(path, 0, 1) != '/')
		path = CONFIG;
	let f = open(c.root + path, 'r');
	if (!f)
		return { configured: false, web_port: SETUP_PORT };
	let text = f.read(65536) ?? '';
	f.close();

	let http = false;
	for (let line in split(text, '\n')) {
		if (match(line, /^[^ #]/s))
			http = !!match(line, /^http:[ ]*$/s);
		let m = http ? match(line, /^  address:[ ]*"?([^ "]*):([0-9]+)"?[ ]*$/s) : null;
		if (!m)
			continue;
		let port = +m[2];
		let local = match(m[1], /^(127\.|localhost$|\[?::1\]?$)/s);
		return { configured: true, web_port: !local && port > 0 && port < 65536 ? port : null };
	}
	return { configured: true, web_port: null };
}

function status(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'adguardhome' })?.adguardhome;
	let running = false;
	for (let name, instance in svc?.instances ?? {})
		if (instance.running)
			running = true;
	return {
		installed: access(c.root + INIT) == true,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]adguardhome`) ?? []) > 0,
		running,
		...web(c),
		job: job_status(c, 'adguardhome'),
	};
}

function service(ctx, action) {
	// Check before indexing, including inherited object names.
	if (type(action) != 'string' || index([ 'start', 'stop', 'restart', 'enable', 'disable' ], action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'adguardhome', ACTIONS[action]);
}

export { status, service };
