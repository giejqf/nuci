// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, encrypt, service } from 'nuci.app.radicale3';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-radicale3-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/etc/radicale3', 0o755);
	mkdir(dir + '/lib', 0o755);
	mkdir(dir + '/lib/apk', 0o755);
	mkdir(dir + '/lib/apk/db', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/bin', 0o755);
	writefile(dir + '/etc/init.d/radicale3', '#!/bin/sh\n');
	writefile(dir + '/usr/bin/radicale3', 'bin');
	writefile(
		dir + '/lib/apk/db/installed',
		'P:python3-openssl\nV:3.13.18-r1\n\nP:python3-passlib\nV:1.9.6-r1\n\nP:python3-bcrypt\nV:5.0.0-r1\n\n'
	);
	symlink('../init.d/radicale3', dir + '/etc/rc.d/S90radicale3');
	let err = null;
	try {
		fn(dir);
	} catch (e) {
		err = e;
	}
	system([ 'rm', '-rf', dir ]);
	if (err)
		die(err);
}

test('status: reports procd state, custom config flag and package capabilities', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				radicale3: { instances: { instance1: { running: true, pid: 5232 } } }
			}
		});
		let st = status({ root, ubus });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 5232);
		eq(st.custom_config, false);
		eq(st.capabilities.ssl, true);
		eq(st.capabilities, { ssl: true, bcrypt: true });

		writefile(root + '/etc/radicale3/config', '[server]\n');
		let st2 = status({ root, ubus });
		eq(st2.custom_config, true);

		writefile(root + '/lib/apk/db/installed', 'P:radicale3\nV:3.9.3-r1\n');
		eq(status({ root, ubus }).capabilities, { ssl: false, bcrypt: false });
	});
});

test('encrypt: validates method and password and delegates to rad3-enc', () => {
	let seen = null;
	let res = encrypt({
		encrypt: (method, pw) => {
			seen = [ method, pw ];
			return { encrypted_password: '$6$salt$hash' };
		}
	}, 'sha512', 's3cr3t');
	eq(res.method, 'sha512');
	eq(res.encrypted_password, '$6$salt$hash');
	eq(seen, [ 'sha512', 's3cr3t' ]);

	eq(encrypt({}, 'bogus', 'pw'), STATUS.INVALID_ARGUMENT);
	eq(encrypt({}, 'argon2', 'pw'), STATUS.INVALID_ARGUMENT);
	eq(encrypt({}, 'sha512', ''), STATUS.INVALID_ARGUMENT);
	eq(encrypt({}, 'sha512', 'bad\npass'), STATUS.INVALID_ARGUMENT);
	eq(encrypt({ encrypt: () => ({ error: 'failed' }) }, 'sha512', 'pw'), STATUS.UNKNOWN_ERROR);
});

test('service: validates strict action allowlist', () => {
	with_root('service', (root) => {
		let spawned = [];
		let ctx = {
			root,
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		};
		for (let a in [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ])
			service(ctx, a);
		eq(length(spawned), 6);
		eq(spawned[0], [ RUNNER, 'radicale3', '/etc/init.d/radicale3', 'start' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
