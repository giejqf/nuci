// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.ustreamer';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-ustreamer-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/dev`, 0o755);

writefile(`${root}/etc/init.d/ustreamer`, '#!/bin/sh\n');
writefile(`${root}/usr/bin/ustreamer`, 'bin');
writefile(`${root}/etc/rc.d/S90ustreamer`, '');
writefile(`${root}/dev/video0`, '');

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'ustreamer')
			return { ustreamer: { instances: { instance1: {
				running: true, pid: 8080,
				command: [ '/usr/bin/ustreamer', '--device', '/dev/video0', '--port', '8081', '--user', 'cam', '--passwd', 'hunter2' ]
			} } } };
		return null;
	}
};

let st = status({
	root,
	jobs: `${root}/jobs`,
	ubus: fakeBus,
	run: (argv) => argv[1] == '--version' ? '6.52\n' : ''
});
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(st.version == '6.52', 'version');
assert(length(st.devices) == 1 && st.devices[0] == '/dev/video0', 'device path');
assert(st.instances[0].pid === 8080, 'pid');
assert(st.instances[0].device == '/dev/video0' && st.instances[0].port == '8081', 'camera of the instance');
assert(index(sprintf('%J', st), 'hunter2') < 0, 'no password in the status');
assert(service({ root, jobs: `${root}/jobs` }, 'start\nstop') === STATUS.INVALID_ARGUMENT, 'reject a second line');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'reject invalid action');

print('ok - ustreamer ucode tests\n');
