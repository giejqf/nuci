// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, readfile, symlink, writefile } from 'fs';
import { status, get_file, write_file, service, is_safe_squid_path } from 'nuci.app.squid';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-squid-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/config`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/etc/squid`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);
writefile(`${root}/etc/init.d/squid`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S90squid`, '');
writefile(`${root}/usr/sbin/squid`, '');
writefile(`${root}/etc/squid/squid.conf`, 'acl localnet src 10.0.0.0/8\n');
writefile(`${root}/etc/squid/mime.conf`, '^text/plain\t-\tanthony-text.gif\t-\tascii\n');
symlink('/etc/passwd', `${root}/etc/squid/evil.conf`);

let uciState = {
	config_file: '/etc/squid/squid.conf',
	mime_table: '/etc/squid/mime.conf'
};

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	uci: {
		get: (cfg, sec, opt) => (cfg == 'squid' && sec == 'squid' ? uciState[opt] : null)
	},
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'squid')
				return { squid: { instances: { instance1: { running: true, pid: 7777 } } } };
			return null;
		}
	},
	run: (cmd) => {
		if (cmd[0] == '/usr/sbin/squid' && cmd[1] == '-v')
			return "Squid Cache: Version 7.1\nconfigure options: '--enable-ssl-crtd' '--disable-icmp' '--enable-ipv6'\n";
		return null;
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 7777, 'status reports running squid');
assert(st.version == '7.1', 'parses version 7.1');
assert(st.has_icmp === false && st.has_ssl_crtd === true, 'parses compile-time flags');

assert(is_safe_squid_path('/etc/squid/squid.conf') === true, 'valid path accepted');
assert(is_safe_squid_path('/etc/squid/../passwd') === false, 'traversal rejected');
assert(is_safe_squid_path('/tmp/squid.conf') === false, 'non-/etc/squid path rejected');

let f = get_file(mockCtx, 'config_file');
assert(f.content == 'acl localnet src 10.0.0.0/8\n', 'reads squid.conf');
let w = write_file(mockCtx, 'config_file', 'http_access allow localhost\r\n');
assert(w.ok === true && readfile(`${root}/etc/squid/squid.conf`) == 'http_access allow localhost\n', 'writes normalized squid.conf');

assert(get_file(mockCtx, 'other') === STATUS.INVALID_ARGUMENT, 'rejects unknown target');
assert(write_file(mockCtx, 'other', 'x') === STATUS.INVALID_ARGUMENT, 'rejects write to unknown target');

uciState.config_file = '/etc/squid/evil.conf';
assert(get_file(mockCtx, 'config_file') === STATUS.PERMISSION_DENIED, 'refuses symlink read');
assert(write_file(mockCtx, 'config_file', 'x') === STATUS.PERMISSION_DENIED, 'refuses symlink write');

uciState.config_file = '/etc/passwd';
assert(get_file(mockCtx, 'config_file') === STATUS.INVALID_ARGUMENT, 'refuses path outside /etc/squid');

assert(service(mockCtx, 'invalid') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');

print('ok - squid ucode tests\n');
