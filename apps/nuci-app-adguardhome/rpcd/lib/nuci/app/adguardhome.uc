// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob } from 'fs';
import { context } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const INIT = '/etc/init.d/adguardhome';
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ],
};

function status(ctx) {
	let c = context(ctx);
	let svc = c.ubus?.call('service', 'list', { name: 'adguardhome' })?.adguardhome;
	let running = false;
	for (let name, instance in svc?.instances ?? {})
		if (instance.running)
			running = true;
	return {
		enabled: length(glob(`${c.root}/etc/rc.d/S*adguardhome`) ?? []) > 0,
		running,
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
