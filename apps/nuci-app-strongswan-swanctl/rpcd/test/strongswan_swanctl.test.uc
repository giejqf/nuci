// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, service } from 'nuci.app.strongswan_swanctl';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-strongswan-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);
writefile(`${root}/etc/init.d/swanctl`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S90swanctl`, '');
writefile(`${root}/usr/sbin/swanmon`, '');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'swanctl')
				return { swanctl: { instances: { instance1: { running: true, pid: 8822 } } } };
			return null;
		}
	},
	run: (cmd) => {
		if (cmd[0] == '/usr/sbin/swanmon' && cmd[1] == 'version')
			return '{"errors":[],"data":{"daemon":"charon","version":"6.0.7"}}';
		if (cmd[0] == '/usr/sbin/swanmon' && cmd[1] == 'stats')
			return '{"errors":[],"data":{"uptime":{"running":"4 minutes","since":"Dec 07 08:20:28 2026"},"ikesas":{"total":"1","half-open":"0"}}}';
		if (cmd[0] == '/usr/sbin/swanmon' && cmd[1] == 'list-sas')
			return '{"errors":[],"data":[{"hq":{"state":"ESTABLISHED","remote-host":"203.0.113.10","version":"2","established":"120","reauth-time":"3400","child-sas":{"lan-net":{"state":"INSTALLED","mode":"TUNNEL","protocol":"ESP","local-ts":["192.168.1.0/24"],"remote-ts":["10.0.0.0/24"],"encr-alg":"AES_GCM_16","encr-keysize":"256","bytes-in":"1024","bytes-out":"2048","life-time":"3600","install-time":"120","rekey-time":"3100","spi-in":"c0ffee01","spi-out":"deadbeef"}}}}]}';
		return null;
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 8822, 'status running');
assert(st.version.version == '6.0.7' && st.version.daemon == 'charon', 'version parsed');
assert(st.stats.ikesas_total == 1 && st.stats.uptime_running == '4 minutes', 'stats parsed');
assert(length(st.sas) == 1 && st.sas[0].name == 'hq' && length(st.sas[0].children) == 1, 'SAs and CHILD_SAs parsed');
assert(st.sas[0].children[0].spi_in == 'c0ffee01' && st.sas[0].children[0].bytes_out == 2048, 'child SA fields parsed');

assert(service(mockCtx, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');

print('ok - strongswan-swanctl ucode tests\n');
