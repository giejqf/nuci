// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.ttyd';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-ttyd-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
writefile(`${root}/etc/init.d/ttyd`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S99ttyd`, '');
writefile(`${root}/usr/bin/ttyd`, '');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'ttyd')
				return { ttyd: { instances: { instance1: { running: true, pid: 4141 } } } };
			return null;
		}
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(length(st.instances) == 1 && st.instances[0].pid === 4141, 'instance parsed');
assert(service(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');
assert(service(mockCtx, 'start\nreboot') === STATUS.INVALID_ARGUMENT, 'rejects text after a line break');

print('ok - ttyd ucode tests\n');
