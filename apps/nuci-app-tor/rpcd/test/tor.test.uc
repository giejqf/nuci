// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, readfile, symlink, writefile } from 'fs';
import { status, get_custom, write_custom, service } from 'nuci.app.tor';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-tor-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/etc/tor`, 0o755);
mkdir(`${root}/etc/tor/hidden_service`, 0o755);
mkdir(`${root}/etc/tor/hidden_service/web`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);
writefile(`${root}/etc/init.d/tor`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S50tor`, '');
writefile(`${root}/usr/sbin/tor`, '');
writefile(`${root}/etc/tor/hidden_service/web/hostname`, 'example1234567890.onion\n');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'tor')
				return { tor: { instances: { instance1: { running: true, pid: 6161 } } } };
			return null;
		}
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 6161, 'tor running');
assert(length(st.onion_services) == 1 && st.onion_services[0].name == 'web' && st.onion_services[0].hostname == 'example1234567890.onion', 'onion hostname discovered');

let empty = get_custom(mockCtx);
assert(empty.exists === false && empty.content == '', 'missing torrc_custom returns empty');

let wr = write_custom(mockCtx, 'SocksPort 127.0.0.1:9050\r\n');
assert(wr.ok === true && readfile(`${root}/etc/tor/torrc_custom`) == 'SocksPort 127.0.0.1:9050\n', 'writes torrc_custom');

let rd = get_custom(mockCtx);
assert(rd.exists === true && rd.content == 'SocksPort 127.0.0.1:9050\n', 'reads torrc_custom');

assert(service(mockCtx, 'bogus', 'tor') === STATUS.INVALID_ARGUMENT, 'rejects bad action');
assert(service(mockCtx, 'start', 'evil') === STATUS.INVALID_ARGUMENT, 'rejects bad target');

// Symlink refusal check
let root2 = mkdtemp('/tmp/nuci-tor-sym-XXXXXX');
mkdir(`${root2}/etc`, 0o755);
mkdir(`${root2}/etc/tor`, 0o755);
symlink('/etc/passwd', `${root2}/etc/tor/torrc_custom`);
assert(get_custom({ root: root2 }) === STATUS.PERMISSION_DENIED, 'refuses symlink read');
assert(write_custom({ root: root2 }, 'x') === STATUS.PERMISSION_DENIED, 'refuses symlink write');

print('ok - tor ucode tests\n');
