// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/transmission';
const DAEMON = '/usr/bin/transmission-daemon';
const WEB_INDEX = '/usr/share/transmission/web/index.html';
const WEB_PUBLIC = '/usr/share/transmission/public_html/index.html';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function read_uci_info(c) {
	let port = 9091;
	let web_home = '';
	if (c.uci) {
		let all = c.uci.get_all('transmission');
		if (type(all) == 'object') {
			for (let k, sec in all) {
				if (sec?.['.type'] == 'transmission') {
					let p = +(sec.rpc_port ?? '');
					if (p >= 1 && p <= 65535)
						port = p;
					if (type(sec.web_home) == 'string')
						web_home = trim(sec.web_home);
					break;
				}
			}
		}
	}
	return { port, web_home };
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
	let info = read_uci_info(c);
	let web_installed = !!(stat(`${c.root}${WEB_INDEX}`) || stat(`${c.root}${WEB_PUBLIC}`) || info.web_home != '');
	let job = job_status(c, 'transmission');
	delete job.log;

	return {
		installed,
		enabled,
		running,
		pid,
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
