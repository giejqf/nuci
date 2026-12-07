// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, log, setup, service } from 'nuci.app.travelmate';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-travelmate-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/tmp`, 0o755);
writefile(`${root}/etc/init.d/travelmate`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S25travelmate`, '');
writefile(`${root}/usr/bin/travelmate-service.sh`, '');
writefile(`${root}/tmp/trm_runtime.json`, '{"data":{"travelmate_status":"connected (net ok/100)","travelmate_version":"2.4.9","station_id":"radio0/HotelWiFi/-"}}');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'travelmate')
				return { travelmate: { instances: { travelmate: { running: true, pid: 5151 } } } };
			return null;
		}
	},
	run: (cmd) => {
		if (cmd[0] == '/sbin/logread')
			return 'Mon Dec 7 travelmate-2.4.9[5151]: connected to HotelWiFi\n';
		return null;
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 5151, 'status running');
assert(st.runtime.travelmate_version == '2.4.9' && st.runtime.station_id == 'radio0/HotelWiFi/-', 'runtime json parsed');

let lg = log(mockCtx);
assert(length(lg.lines) == 1 && index(lg.lines[0], 'HotelWiFi') > 0, 'logread lines parsed');

assert(setup(mockCtx, 'bad/iface', 'wan', '100') === STATUS.INVALID_ARGUMENT, 'rejects bad iface');
assert(setup(mockCtx, 'trm_wwan', 'wan', 'abc') === STATUS.INVALID_ARGUMENT, 'rejects bad metric');
assert(service(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');

print('ok - travelmate ucode tests\n');
