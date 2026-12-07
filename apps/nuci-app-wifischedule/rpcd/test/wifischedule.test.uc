// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, action } from 'nuci.app.wifischedule';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-wifischedule-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/etc/crontabs`, 0o755);
mkdir(`${root}/sbin`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);

writefile(`${root}/etc/init.d/wifi_schedule`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S99wifi_schedule`, '');
writefile(`${root}/sbin/wifi`, '');
writefile(`${root}/usr/bin/iwinfo`, '');
writefile(`${root}/usr/bin/wifi_schedule.sh`, '#!/bin/ash\n');
writefile(`${root}/etc/crontabs/root`, '0 6 * * 1-5 /usr/bin/wifi_schedule.sh start Businesshours\n# unrelated\n');

let st = status({
	root,
	jobs: `${root}/jobs`,
	run: (argv) => argv[1] == 'getmodules' ? 'mac80211 cfg80211\n' : ''
});
assert(st.installed === true && st.has_wifi === true && st.has_iwinfo === true && st.enabled === true, 'status flags');
assert(st.detected_modules == 'mac80211 cfg80211', 'detected modules');
assert(length(st.cron_entries) == 1, 'cron entry filtered');

assert(action({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid op');

print('ok - wifischedule ucode tests\n');
