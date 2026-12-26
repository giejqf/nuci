// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.udpxy';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-udpxy-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
writefile(`${root}/etc/init.d/udpxy`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S50udpxy`, '');
writefile(`${root}/usr/bin/udpxy`, '');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args?.name == 'udpxy')
				return { udpxy: { instances: { instance1: { running: true, pid: 4022 } } } };
			return null;
		}
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(length(st.instances) == 1 && st.instances[0].pid === 4022, 'instance pid');
assert(service(mockCtx, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');
assert(service(mockCtx, 'start\nreboot') === STATUS.INVALID_ARGUMENT, 'rejects an action with a second line');
assert(service(mockCtx, 123) === STATUS.INVALID_ARGUMENT, 'rejects non-string action');

print('ok - udpxy ucode tests\n');
