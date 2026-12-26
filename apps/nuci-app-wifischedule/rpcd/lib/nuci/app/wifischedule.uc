// SPDX-License-Identifier: Apache-2.0
'use strict';

import { basename, glob, lstat, readfile, readlink, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/wifi_schedule';
const SCRIPT = '/usr/bin/wifi_schedule.sh';
const CRONTAB = '/etc/crontabs/root';

function cron_entries(c) {
	let full = c.root + CRONTAB;
	if (lstat(full)?.type != 'file')
		return [];
	return filter(map(split(readfile(full, 32768) ?? '', '\n'), l => trim(l)),
		l => index(l, SCRIPT) >= 0 && substr(l, 0, 1) != '#');
}

// The drivers of the radios and the modules they use, in the order they can
// be unloaded. The script's own "getmodules" waits for its lock (and would
// block rpcd), and finds nothing while no network is up.
function detected_modules(c) {
	let drivers = [];
	for (let link in glob(c.root + '/sys/class/ieee80211/*/device/driver/module') ?? []) {
		let name = basename(readlink(link) ?? '');
		if (match(name, /^[A-Za-z0-9_-]+$/s) && index(drivers, name) < 0)
			push(drivers, name);
	}
	let used = [];
	for (let line in split(readfile(c.root + '/proc/modules', 65536) ?? '', '\n')) {
		let f = split(line, ' ');
		let users = split(f[3] ?? '', ',');
		if (length(filter(drivers, d => index(users, d) >= 0)) && index(drivers, f[0]) < 0)
			push(used, f[0]);
	}
	return [ ...drivers, ...used ];
}

function radios(c) {
	let total = 0, on = 0;
	c.uci?.foreach('wireless', 'wifi-device', s => {
		total++;
		if (s.disabled != '1')
			on++;
	});
	return { total, on };
}

function status(ctx) {
	let c = context(ctx);
	let job = job_status(c, 'wifischedule');
	delete job.log;

	return {
		installed: !!stat(c.root + SCRIPT),
		has_wifi: !!stat(c.root + '/sbin/wifi'),
		has_iwinfo: !!stat(c.root + '/usr/bin/iwinfo'),
		enabled: length(glob(c.root + '/etc/rc.d/S[0-9][0-9]wifi_schedule') ?? []) > 0,
		radios: radios(c),
		detected_modules: detected_modules(c),
		cron_entries: cron_entries(c),
		job
	};
}

const ACTIONS = {
	start: [ SCRIPT, 'start', 'manual' ],
	stop: [ SCRIPT, 'stop', 'manual' ],
	forcestop: [ SCRIPT, 'forcestop', 'manual' ],
	cron: [ SCRIPT, 'cron' ],
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ],
};

function action(ctx, op) {
	let argv = (type(op) == 'string') ? ACTIONS[op] : null;
	return argv ? start(context(ctx), 'wifischedule', argv) : STATUS.INVALID_ARGUMENT;
}

export { status, action };
