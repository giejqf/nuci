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
			'{"pagekitec_version":"0.91.201110C","pagekitec_status":"problems","pagekitec_status_code":50,"pagekitec_pid":912,"pagekitec_update_min_interval":240,"pagekitec_update_ts":1798172238,"secret":"SHOULD_NOT_LEAK"}'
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
		eq(st.runtime, { state: 'problems', updated: 1798172238 });
		eq(index(sprintf('%J', st), 'KITESECRET') < 0, true);
		eq(index(sprintf('%J', st), 'SHOULD_NOT_LEAK') < 0, true);
	});
});

test('status: ignores a summary left by an earlier process or with an unknown state', () => {
	with_root('stale', (root) => {
		let ubus = ubus_stub({
			'service.list': { pagekitec: { instances: { instance1: { running: true, pid: 913 } } } }
		});
		let path = root + '/tmp/pagekite.status.json';
		writefile(path, '{"pagekitec_status":"flying","pagekitec_pid":912,"pagekitec_update_ts":1}');
		eq(status({ root, ubus }).runtime, null);
		writefile(path, '{"pagekitec_status":"<b>x</b>","pagekitec_pid":913,"pagekitec_update_ts":1}');
		eq(status({ root, ubus }).runtime, null);
		writefile(path, '{"pagekitec_status":"flying","pagekitec_pid":913,"pagekitec_update_ts":1}');
		eq(status({ root, ubus }).runtime, { state: 'flying', updated: 1 });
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
		eq(service(ctx, 'start\n'), STATUS.INVALID_ARGUMENT);
	});
});

done();
