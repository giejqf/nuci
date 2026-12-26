// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.watchcat';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-watchcat-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
writefile(`${root}/etc/init.d/watchcat`, '#!/bin/sh\n');
writefile(`${root}/usr/bin/watchcat.sh`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S97watchcat`, '');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args?.name == 'watchcat')
				return { watchcat: { instances: { watchcat_cfg01: { running: true, pid: 3333 } } } };
			return null;
		}
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(st.instances[0].pid === 3333, 'pid');
for (let a in [ 'invalid', 'start\nstop' ])
	assert(service(mockCtx, a) === STATUS.INVALID_ARGUMENT, 'rejects invalid action');

print('ok - watchcat ucode tests\n');
