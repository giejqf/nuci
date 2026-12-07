// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, readfile, symlink, writefile } from 'fs';
import { status, poll, clear, service } from 'nuci.app.wifihistory';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-wifihistory-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/libexec`, 0o755);
mkdir(`${root}/usr/libexec/nuci`, 0o755);
mkdir(`${root}/var`, 0o755);
mkdir(`${root}/var/lib`, 0o755);
mkdir(`${root}/var/lib/nuci-wifihistory`, 0o755);

writefile(`${root}/etc/init.d/nuci-wifihistory`, '#!/bin/sh\n');
writefile(`${root}/usr/libexec/nuci/wifihistory-poll`, '');
writefile(`${root}/etc/rc.d/S99nuci-wifihistory`, '');
writefile(`${root}/var/lib/nuci-wifihistory/history.json`, sprintf('%J', {
	'AA:BB:CC:DD:EE:01': {
		mac: 'AA:BB:CC:DD:EE:01',
		hostname: 'laptop',
		ipv4: '192.168.1.50',
		network: 'OpenWrt',
		ifname: 'phy0-ap0',
		connected: true,
		signal: -55,
		noise: -92,
		first_seen: 1000,
		last_seen: 2000
	}
}));

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'nuci-wifihistory')
			return { 'nuci-wifihistory': { instances: { 'nuci-wifihistory': { running: true, pid: 5151 } } } };
		return null;
	}
};

let st = status({ root, jobs: `${root}/jobs`, ubus: fakeBus });
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(length(st.history) == 1 && st.history[0].hostname == 'laptop', 'history loaded');

let p = poll({ root, spawn: () => 0 });
assert(p.ok === true && length(p.history) == 1, 'poll ok');

let cl = clear({ root });
assert(cl.ok === true && trim(readfile(`${root}/var/lib/nuci-wifihistory/history.json`)) == '{}', 'cleared');

let symRoot = mkdtemp('/tmp/nuci-wifihistory-sym-XXXXXX');
mkdir(`${symRoot}/var`, 0o755);
mkdir(`${symRoot}/var/lib`, 0o755);
mkdir(`${symRoot}/var/lib/nuci-wifihistory`, 0o755);
symlink('/etc/passwd', `${symRoot}/var/lib/nuci-wifihistory/history.json`);
assert(clear({ root: symRoot }) === STATUS.PERMISSION_DENIED, 'refuses symlink clear');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid action');

print('ok - wifihistory ucode tests\n');
