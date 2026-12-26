// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, log, service } from 'nuci.app.travelmate';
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
mkdir(`${root}/etc/travelmate`, 0o755);
for (let d in [ 'tmp', 'var', 'var/run', 'var/run/travelmate' ])
	mkdir(`${root}/${d}`, 0o755);
writefile(`${root}/etc/travelmate/hotel.login`, '');
writefile(`${root}/etc/travelmate/mail.template`, '');
writefile(`${root}/etc/init.d/travelmate`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S25travelmate`, '');
writefile(`${root}/usr/bin/travelmate-service.sh`, '');
const RUNTIME = `${root}/var/run/travelmate/travelmate.runtime.json`;
writefile(RUNTIME, '{"data":{"travelmate_status":"connected, net ok/68","backend_ver":"2.4.9-r8","station_id":"radio0/HotelWiFi/-"}}');

let global = { trm_enabled: '1', trm_iface: 'trm_wwan' };
let logread = null;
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
	uci: { get: (config, section, option) => config == 'travelmate' && section == 'global' ? global[option] : null },
	run: (cmd) => {
		logread = cmd;
		if (cmd[0] == '/sbin/logread')
			return 'Mon Dec 7 trm-2.4.9-r8[5151]: connected to HotelWiFi\n';
		return null;
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 5151, 'status running');
assert(st.runtime.backend_ver == '2.4.9-r8' && st.runtime.station_id == 'radio0/HotelWiFi/-', 'runtime json parsed');
assert(st.active === true && st.iface == 'trm_wwan', 'configuration needed for a start reported');
assert(length(st.scripts) == 1 && st.scripts[0] == '/etc/travelmate/hotel.login', 'login scripts listed');

writefile(`${root}/tmp/trm.json`, '{"data":{"travelmate_status":"processing"}}');
global = { trm_rtfile: '/tmp/trm.json' };
st = status(mockCtx);
assert(st.runtime.travelmate_status == 'processing' && st.active === false && st.iface == '', 'configured runtime file read');
for (let bad in [ '/etc/shadow', '/tmp/../etc/shadow', '/tmp/trm.json\n/etc/shadow' ]) {
	global = { trm_rtfile: bad };
	assert(status(mockCtx).runtime.backend_ver == '2.4.9-r8', 'runtime files elsewhere ignored');
}
writefile(RUNTIME, '{"data":{}}');
assert(status(mockCtx).runtime == null, 'no state before the first run');

let lg = log(mockCtx);
assert(length(lg.lines) == 1 && index(lg.lines[0], 'HotelWiFi') > 0, 'logread lines parsed');
assert(join(' ', logread) == '/sbin/logread -e trm-', 'log filtered by the tag travelmate uses');

assert(service(mockCtx, 'start\nx') === STATUS.INVALID_ARGUMENT, 'rejects an action with a second line');
assert(service(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');

print('ok - travelmate ucode tests\n');
