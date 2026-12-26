// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, lstat, mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, log, service, regenerate_key } from 'nuci.app.rustdesk_server';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-rustdesk-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/etc/rustdesk', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/bin', 0o755);
	writefile(dir + '/etc/init.d/rustdesk-server', '#!/bin/sh\n');
	writefile(dir + '/usr/bin/hbbs', '#!/bin/sh\n');
	chmod(dir + '/usr/bin/hbbs', 0o755);
	writefile(dir + '/etc/rustdesk/id_ed25519', 'PRIVATE_SECRET\n');
	writefile(dir + '/etc/rustdesk/id_ed25519.pub', 'PUBKEY_BASE64==\n');
	symlink('../init.d/rustdesk-server', dir + '/etc/rc.d/S98rustdesk-server');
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

test('status: reports hbbs/hbbr procd state, binaries, versions and public key only', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				'rustdesk-server': {
					instances: {
						hbbs: { running: true, pid: 21116 },
						hbbr: { running: false }
					}
				}
			}
		});
		let st = status({
			root,
			ubus,
			run: (argv) => argv[0] == '/usr/bin/hbbs' ? 'hbbs 1.1.14\n' : null
		});
		eq(st.enabled, true);
		eq(st.hbbs.exists, true);
		eq(st.hbbs.running, true);
		eq(st.hbbs.pid, 21116);
		eq(st.hbbs.version, 'hbbs 1.1.14');
		eq(st.hbbr.exists, false);
		eq(st.hbbr.running, false);
		eq(st.key.exists, true);
		eq(st.key.public_key, 'PUBKEY_BASE64==');
		// Not asked again while the program is the same.
		eq(status({ root, ubus, run: () => die('asked again') }).hbbs.version, 'hbbs 1.1.14');
	});
});

test('regenerate_key: stops service, deletes regular keypair, restarts and refuses symlinks', () => {
	with_root('regen', (root) => {
		let ran = [];
		let spawned = [];
		let res = regenerate_key({
			root,
			run: (argv) => {
				push(ran, argv);
				return '';
			},
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		});
		eq(res.name, 'rustdesk-server');
		eq(ran[0], [ '/etc/init.d/rustdesk-server', 'stop' ]);
		eq(spawned[0], [ RUNNER, 'rustdesk-server', '/etc/init.d/rustdesk-server', 'start' ]);
		eq(lstat(root + '/etc/rustdesk/id_ed25519'), null);
		eq(lstat(root + '/etc/rustdesk/id_ed25519.pub'), null);

		symlink('/etc/passwd', root + '/etc/rustdesk/id_ed25519.pub');
		eq(regenerate_key({ root, run: () => '', spawn: () => 0 }), STATUS.PERMISSION_DENIED);
	});
});

test('service & log: validates strict action allowlist and reads bounded log', () => {
	with_root('svc', (root) => {
		let spawned = [];
		let ctx = {
			root,
			run: () => 'line1\nline2\n',
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		};
		for (let a in [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable' ])
			service(ctx, a);
		eq(length(spawned), 6);
		for (let a in [ 'invalid', 'start\n', 'start\nstop', null ])
			eq(service(ctx, a), STATUS.INVALID_ARGUMENT);
		let lg = log(ctx);
		eq(lg.text, 'line1\nline2\n');
		eq(lg.truncated, false);
	});
});

done();
