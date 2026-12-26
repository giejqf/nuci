// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.xfrpc';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-xfrpc-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/var`, 0o755);
mkdir(`${root}/var/etc`, 0o755);

writefile(`${root}/etc/init.d/xfrpc`, '#!/bin/sh\n');
writefile(`${root}/usr/bin/xfrpc`, '');
writefile(`${root}/etc/rc.d/S99xfrpc`, '');
writefile(`${root}/var/etc/xfrpc.ini`, '[common]\nserver_addr = 127.0.0.1\ntoken = supersecret\n');

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'xfrpc')
			return { xfrpc: { instances: { instance1: { running: true, pid: 7000 } } } };
		return null;
	}
};

let st = status({ root, jobs: `${root}/jobs`, ubus: fakeBus });
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(st.instances[0].pid === 7000, 'pid');
assert(index(st.generated_ini, 'supersecret') < 0, 'token redacted');
assert(index(st.generated_ini, 'token = [redacted]') >= 0, 'redaction marker');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid action');
assert(service({ root, jobs: `${root}/jobs` }, 'start\nreboot') === STATUS.INVALID_ARGUMENT, 'rejects an action with a second line');

print('ok - xfrpc ucode tests\n');
