// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/pppoe-server';
const DAEMON = '/usr/sbin/pppoe-server';
const ACTIONS = [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ];

function list_networks(c) {
	let out = [];
	c.uci?.foreach('network', 'interface', (s) => {
		if (s['.name'] != 'loopback')
			push(out, s['.name']);
	});
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'pppoe-server' })?.['pppoe-server'];
	let instances = length(filter(values(svc?.instances ?? {}), (i) => i?.running));
	let job = job_status(c, 'rp-pppoe-server');
	delete job.log;
	return {
		installed: !!(stat(`${c.root}${INIT}`) && stat(`${c.root}${DAEMON}`)),
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]pppoe-server`) ?? []) > 0,
		running: instances > 0,
		instances,
		networks: list_networks(c),
		job
	};
}

function service(ctx, action) {
	if (type(action) != 'string' || index(ACTIONS, action) < 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	if (!stat(`${c.root}${INIT}`))
		return STATUS.NOT_FOUND;
	return start(c, 'rp-pppoe-server', [ INIT, action ]);
}

export { status, service };
