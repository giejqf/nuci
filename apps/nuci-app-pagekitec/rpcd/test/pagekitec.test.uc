// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, service } from 'nuci.app.pagekitec';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-pagekitec-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/bin', 0o755);
	mkdir(dir + '/tmp', 0o755);
	writefile(dir + '/etc/init.d/pagekitec', '#!/bin/sh\n');
	writefile(dir + '/usr/bin/pagekitec', 'bin');
	symlink('../init.d/pagekitec', dir + '/etc/rc.d/S90pagekitec');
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

test('status: reports procd state and sanitized pagekite.status.json without command secrets', () => {
	with_root('status', (root) => {
		writefile(
			root + '/tmp/pagekite.status.json',
			'{"status_code":20,"status_text":"Waiting for frontend","live_streams":0,"live_frontends":1,"live_kites":2,"secret":"SHOULD_NOT_LEAK"}'
		);
		let ubus = ubus_stub({
			'service.list': {
				pagekitec: {
					instances: {
						instance1: {
							running: true,
							pid: 912,
							command: [ '/usr/bin/pagekitec', '-s', '80', 'http', 'demo.pagekite.me', '0', 'KITESECRET' ]
						}
					}
				}
			}
		});
		let st = status({ root, ubus });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 912);
		eq(st.runtime, {
			status_code: 20,
			status_text: 'Waiting for frontend',
			live_streams: 0,
			live_frontends: 1,
			live_kites: 2
		});
		eq(index(sprintf('%J', st), 'KITESECRET') < 0, true);
		eq(index(sprintf('%J', st), 'SHOULD_NOT_LEAK') < 0, true);
	});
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
		eq(spawned[0], [ RUNNER, 'pagekitec', '/etc/init.d/pagekitec', 'start' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
