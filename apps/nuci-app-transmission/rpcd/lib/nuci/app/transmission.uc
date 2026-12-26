// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';
import { process_started } from 'nuci.network';

const INIT = '/etc/init.d/transmission';
const DAEMON = '/usr/bin/transmission-daemon';
const CONFIG = '/etc/config/transmission';
const WEB_INDEX = '/usr/share/transmission/web/index.html';
const WEB_PUBLIC = '/usr/share/transmission/public_html/index.html';
// No "reload": the stock init signals a procd service named after the binary,
// which does not exist, so it fails and the daemon keeps its old settings.
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];

// What the committed settings say (the init script uses every section; the
// package ships one and the page edits the first).
function settings(c) {
	let out = { active: false, port: 9091, web_home: '' };
	let first = true;

	c.uci?.foreach('transmission', 'transmission', (s) => {
		if (!first)
			return;

		first = false;
		out.active = index([ '1', 'on', 'true', 'yes', 'enabled' ], s.enabled) >= 0;

		if (type(s.rpc_port) == 'string' && match(s.rpc_port, /^[0-9]{1,5}$/s) && +s.rpc_port >= 1 && +s.rpc_port <= 65535)
			out.port = +s.rpc_port;

		if (type(s.web_home) == 'string')
			out.web_home = trim(s.web_home);
	});

	return out;
}

// Settings are read when the daemon starts, and applying them does not
// restart it: true when the config was written after that.
function restart_needed(c, pid) {
	let started = pid ? process_started(c, pid) : null;
	let config = stat(`${c.root}${CONFIG}`);

	return started != null && config != null && config.mtime > started;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`));
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]transmission`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'transmission' })?.transmission;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let info = settings(c);
	let web_installed = !!(stat(`${c.root}${WEB_INDEX}`) || stat(`${c.root}${WEB_PUBLIC}`) || info.web_home != '');
	let job = job_status(c, 'transmission');
	delete job.log;

	return {
		installed,
		enabled,
		running,
		pid,
		active: info.active,
		restart_needed: restart_needed(c, pid),
		web_installed,
		rpc_port: info.port,
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'transmission', [ INIT, action ]);
}

export { status, service };
