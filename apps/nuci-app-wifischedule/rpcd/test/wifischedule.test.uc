// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { uci_stub } from 'stubs';
import { RUNNER } from 'nuci.job';
import { STATUS } from 'nuci.rpc';
import { status, action } from 'nuci.app.wifischedule';

let root = mkdtemp('/tmp/nuci-wifischedule-test-XXXXXX');

function put(path, text) {
	let dir = root;
	let parts = split(path, '/');
	for (let part in slice(parts, 1, -1)) {
		dir += '/' + part;
		mkdir(dir, 0o755);
	}
	if (text != null)
		writefile(root + path, text);
}

put('/etc/rc.d/S99wifi_schedule', '');
put('/sbin/wifi', '');
put('/usr/bin/iwinfo', '');
put('/usr/bin/wifi_schedule.sh', '');
put('/etc/crontabs/root', '00 06 * * Mon,Tue /usr/bin/wifi_schedule.sh start Work\n' +
	'# 00 06 * * Mon /usr/bin/wifi_schedule.sh start Old\n5 4 * * * /sbin/reboot\n' +
	'*/10 * * * * /bin/nice -n 19 /usr/bin/wifi_schedule.sh recheck\n');
put('/proc/modules', 'wireguard 61440 0 - Live 0x0\nmac80211_hwsim 77824 0 - Live 0x0 (O)\n' +
	'mac80211 663552 1 mac80211_hwsim, Live 0x0 (O)\n' +
	'cfg80211 356352 2 mac80211_hwsim,mac80211, Live 0x0 (O)\n');
for (let phy in [ 'phy0', 'phy1' ]) {
	put(`/sys/class/ieee80211/${phy}/device/driver/x`);
	symlink('../../../../../module/mac80211_hwsim', `${root}/sys/class/ieee80211/${phy}/device/driver/module`);
}

let calls = [];
let ctx = {
	root,
	uci: uci_stub({ wireless: {
		radio0: { '.type': 'wifi-device', disabled: '1' },
		radio1: { '.type': 'wifi-device' },
		default_radio0: { '.type': 'wifi-iface', disabled: '1' },
	} }),
	run: () => die('status must not wait for a program'),
	spawn: a => { push(calls, a); return 0; },
};

test('status reads files only and reports radios, modules and cron entries', () => {
	let s = status(ctx);
	eq([ s.installed, s.has_wifi, s.has_iwinfo, s.enabled ], [ true, true, true, true ]);
	eq(s.radios, { total: 2, on: 1 });
	eq(s.detected_modules, [ 'mac80211_hwsim', 'mac80211', 'cfg80211' ]);
	eq(s.cron_entries, [
		'00 06 * * Mon,Tue /usr/bin/wifi_schedule.sh start Work',
		'*/10 * * * * /bin/nice -n 19 /usr/bin/wifi_schedule.sh recheck',
	]);
	eq('log' in s.job, false);
});

test('actions are a fixed list', () => {
	for (let op in [ 'reload', 'cron\nstart', 'start\n', '', '__proto__', 1, null, [ 'start' ] ])
		eq(action(ctx, op), STATUS.INVALID_ARGUMENT);
	eq(length(calls), 0);
	action(ctx, 'forcestop');
	eq(calls[0], [ RUNNER, 'wifischedule', '/usr/bin/wifi_schedule.sh', 'forcestop', 'manual' ]);
});

system([ 'rm', '-r', root ]);
done();
