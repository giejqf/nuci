// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, lstat, readfile, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/wifi_schedule';
const SCRIPT = '/usr/bin/wifi_schedule.sh';
const CRONTAB = '/etc/crontabs/root';

function read_cron_entries(c) {
	let full = `${c.root}${CRONTAB}`;
	let st = lstat(full);
	if (!st || st.type != 'file')
		return [];
	let raw = readfile(full, 32768) ?? '';
	let out = [];
	for (let line in split(raw, '\n')) {
		let t = trim(line);
		if (length(t) > 0 && index(t, 'wifi_schedule.sh') >= 0)
			push(out, t);
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = !!stat(`${c.root}${SCRIPT}`);
	let has_wifi = !!stat(`${c.root}/sbin/wifi`);
	let has_iwinfo = !!stat(`${c.root}/usr/bin/iwinfo`);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]wifi_schedule`) ?? []) > 0;
	let detected_modules = '';
	if (installed) {
		let m = c.run([ SCRIPT, 'getmodules' ]);
		if (type(m) == 'string')
			detected_modules = trim(m);
	}
	let cron_entries = read_cron_entries(c);
	let job = job_status(c, 'wifischedule');
	delete job.log;

	return {
		installed,
		has_wifi,
		has_iwinfo,
		enabled,
		detected_modules,
		cron_entries,
		job
	};
}

function action(ctx, op) {
	let c = context(ctx);
	if (type(op) != 'string')
		return STATUS.INVALID_ARGUMENT;
	let argv = null;
	if (op == 'start' || op == 'stop' || op == 'forcestop')
		argv = [ SCRIPT, op, 'manual' ];
	else if (op == 'cron')
		argv = [ SCRIPT, 'cron' ];
	else if (op == 'enable' || op == 'disable')
		argv = [ INIT, op ];
	else
		return STATUS.INVALID_ARGUMENT;

	return start(c, 'wifischedule', argv);
}

export { status, action };
