// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service, parse_stats_html } from 'nuci.app.tinyproxy';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-tinyproxy-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/bin`, 0o755);
writefile(`${root}/etc/init.d/tinyproxy`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S50tinyproxy`, '');
writefile(`${root}/usr/bin/tinyproxy`, '');
writefile(`${root}/bin/uclient-fetch`, '');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	uci: {
		get_all: () => ({ cfg01: { '.type': 'tinyproxy', Port: '8899' } })
	},
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'tinyproxy')
				return { tinyproxy: { instances: { instance1: { running: true, pid: 3344 } } } };
			return null;
		}
	},
	run: (cmd) => {
		if (cmd[0] == '/bin/uclient-fetch' && cmd[6] == 'http://127.0.0.1:8899/')
			return '<html><body><table><tr><th>Number of open connections</th><td>1</td></tr><tr><th>Number of requests</th><td>7</td></tr></table></body></html>';
		return null;
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 3344, 'status running');
assert(st.port === 8899, 'reads configured port');
assert(length(st.stats) == 2 && st.stats[1].label == 'Number of requests' && st.stats[1].value == '7', 'parses HTML stats safely');

let fb = parse_stats_html('<p>Number of open connections: 2<br/>Number of requests: 11</p>');
assert(length(fb) == 2 && fb[1].value == '11', 'parses fallback stats lines');

assert(service(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');
assert(service(mockCtx, 'start\nreboot') === STATUS.INVALID_ARGUMENT, 'rejects an action with a second line');

print('ok - tinyproxy ucode tests\n');
