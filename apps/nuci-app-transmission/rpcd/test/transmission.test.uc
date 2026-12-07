// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.transmission';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-transmission-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/usr/share`, 0o755);
mkdir(`${root}/usr/share/transmission`, 0o755);
mkdir(`${root}/usr/share/transmission/web`, 0o755);
writefile(`${root}/etc/init.d/transmission`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S99transmission`, '');
writefile(`${root}/usr/bin/transmission-daemon`, '');
writefile(`${root}/usr/share/transmission/web/index.html`, '<html></html>');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	uci: {
		get_all: () => ({ cfg01: { '.type': 'transmission', rpc_port: '9095' } })
	},
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'transmission')
				return { transmission: { instances: { instance1: { running: true, pid: 7272 } } } };
			return null;
		}
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 7272, 'status running');
assert(st.web_installed === true && st.rpc_port === 9095, 'reads web UI and rpc_port');
assert(service(mockCtx, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');

print('ok - transmission ucode tests\n');
