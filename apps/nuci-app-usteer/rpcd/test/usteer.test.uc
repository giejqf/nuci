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
		if (obj == 'usteer' && method == 'remote_info') {
			let nodes = { '192.168.1.2#hostapd.wlan0': { ssid: 'Peer', freq: 'x', rrm_nr: [ 'a' ], roam_events: { source: 2, target: null } } };
			for (let i = 0; i < 300; i++)
				nodes[`10.0.0.${i}#hostapd.wlan0`] = {};
			return nodes;
		}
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
assert(st.local_info['hostapd.phy0-ap0'].n_assoc === 1 && st.local_info['hostapd.phy0-ap0'].load === 12, 'local fields');
assert(st.clients['aa:bb:cc:dd:ee:ff']['hostapd.phy0-ap0'].signal === -58, 'client signal');
// Peers are other hosts: unknown fields and wrong types are dropped, long lists cut.
assert(sprintf('%J', st.remote_info['192.168.1.2#hostapd.wlan0']) == sprintf('%J', { ssid: 'Peer', roam_events: { source: 2 } }), 'remote projection');
assert(length(st.remote_info) === 256 && st.truncated === true, 'bounded remote nodes');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'reject invalid action');
assert(service({ root, jobs: `${root}/jobs` }, 'start\n') === STATUS.INVALID_ARGUMENT, 'reject a line break in the action');

print('ok - usteer ucode tests\n');
