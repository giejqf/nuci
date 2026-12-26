// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, symlink, writefile } from 'fs';
import { status, log, service } from 'nuci.app.v2raya';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-v2raya-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/var`, 0o755);
mkdir(`${root}/var/log`, 0o755);
mkdir(`${root}/var/log/v2raya`, 0o755);

writefile(`${root}/etc/init.d/v2raya`, '#!/bin/sh\n');
writefile(`${root}/usr/bin/v2raya`, '');
writefile(`${root}/etc/rc.d/S99v2raya`, '');
writefile(`${root}/var/log/v2raya/v2raya.log`, 'line1\nline2\n');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args?.name == 'v2raya')
				return { v2raya: { instances: { v2raya: { running: true, pid: 2017 } } } };
			return null;
		}
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(st.instances[0].pid === 2017, 'pid');

let lg = log({ root });
assert(lg.exists === true && lg.content == 'line1\nline2', 'log read');

// A long log: the newest lines count, without the one cut in half.
let long = '';
for (let i = 1; i <= 2000; i++)
	long += sprintf('2026/12/25 04:21:03.601  [I] [main.go:29]  line %04d\n', i);
writefile(`${root}/var/log/v2raya/v2raya.log`, long);
let tail = split(log({ root }).content, '\n');
assert(length(tail) == 200, 'log line limit');
assert(tail[199] == '2026/12/25 04:21:03.601  [I] [main.go:29]  line 2000', 'log ends with the newest line');
writefile(`${root}/var/log/v2raya/v2raya.log`, 'x' + long + '\n' + replace(sprintf('%40000s', ''), / /gs, 'y') + '\nlast');
assert(log({ root }).content == 'last', 'a cut line is dropped');

let symRoot = mkdtemp('/tmp/nuci-v2raya-sym-XXXXXX');
mkdir(`${symRoot}/var`, 0o755);
mkdir(`${symRoot}/var/log`, 0o755);
mkdir(`${symRoot}/var/log/v2raya`, 0o755);
symlink('/etc/passwd', `${symRoot}/var/log/v2raya/v2raya.log`);
assert(log({ root: symRoot }) === STATUS.PERMISSION_DENIED, 'refuses symlink log');

assert(service(mockCtx, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid action');

print('ok - v2raya ucode tests\n');
