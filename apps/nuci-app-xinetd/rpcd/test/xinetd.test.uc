// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.xinetd';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-xinetd-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);
writefile(`${root}/etc/init.d/xinetd`, '#!/bin/sh\n');
writefile(`${root}/usr/sbin/xinetd`, '');
writefile(`${root}/etc/rc.d/S50xinetd`, '');

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'xinetd')
			return { xinetd: { instances: { instance1: { running: true, pid: 6556 } } } };
		return null;
	}
};

let st = status({ root, jobs: `${root}/jobs`, ubus: fakeBus });
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(st.instances[0].pid === 6556, 'pid');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid action');

print('ok - xinetd ucode tests\n');
