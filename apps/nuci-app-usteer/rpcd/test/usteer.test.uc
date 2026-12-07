// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.usteer';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-usteer-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/sbin`, 0o755);

writefile(`${root}/etc/init.d/usteer`, '#!/bin/sh\n');
writefile(`${root}/sbin/usteerd`, 'bin');
writefile(`${root}/etc/rc.d/S50usteer`, '');

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'usteer')
			return { usteer: { instances: { instance1: { running: true, pid: 1234 } } } };
		if (obj == 'usteer' && method == 'local_info')
			return { 'hostapd.phy0-ap0': { bssid: '00:11:22:33:44:55', ssid: 'OpenWrt', freq: 5180, n_assoc: 1, noise: -90, load: 12, max_assoc: 64 } };
		if (obj == 'usteer' && method == 'remote_hosts')
			return { '192.168.1.2': { id: 42 } };
		if (obj == 'usteer' && method == 'remote_info')
			return {};
		if (obj == 'usteer' && method == 'get_clients')
			return { 'aa:bb:cc:dd:ee:ff': { 'hostapd.phy0-ap0': { connected: true, signal: -58 } } };
		if (obj == 'usteer' && method == 'get_config')
			return { syslog: true, debug_level: 2 };
		return null;
	}
};

let st = status({ root, jobs: `${root}/jobs`, ubus: fakeBus });
assert(st.installed === true && st.enabled === true && st.running === true && st.ubus_available === true, 'status running');
assert(st.instances[0].pid === 1234, 'pid');
assert(st.local_info['hostapd.phy0-ap0'].ssid == 'OpenWrt', 'local ssid');
assert(st.remote_hosts['192.168.1.2'].id === 42, 'remote host');
assert(st.active_config.debug_level === 2, 'active config');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'reject invalid action');

print('ok - usteer ucode tests\n');
