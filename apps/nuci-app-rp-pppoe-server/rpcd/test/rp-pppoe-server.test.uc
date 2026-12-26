// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, service } from 'nuci.app.rp_pppoe_server';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-pppoe-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	writefile(dir + '/etc/init.d/pppoe-server', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/pppoe-server', 'bin');
	symlink('../init.d/pppoe-server', dir + '/etc/rc.d/S50pppoe-server');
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

test('status: reports procd state and logical networks', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				'pppoe-server': {
					instances: {
						instance1: { running: true, pid: 4444 },
						instance2: { running: false, exit_code: 1 }
					}
				}
			}
		});
		let uci = uci_stub({
			network: {
				loopback: { '.type': 'interface', '.name': 'loopback' },
				lan: { '.type': 'interface', '.name': 'lan' },
				wan: { '.type': 'interface', '.name': 'wan' }
			}
		});
		let st = status({ root, ubus, uci });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.instances, 1);
		eq(st.networks, [ 'lan', 'wan' ]);

		let idle = status({ root, ubus: ubus_stub({ 'service.list': {} }), uci: uci_stub({}) });
		eq(idle.running, false);
		eq(idle.networks, []);
	});
});

test('service: validates the action and the installed init script', () => {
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
		eq(spawned[0], [ RUNNER, 'rp-pppoe-server', '/etc/init.d/pppoe-server', 'start' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
		eq(service(ctx, "start\nstop"), STATUS.INVALID_ARGUMENT);
		eq(service({ ...ctx, root: root + '/none' }, 'start'), STATUS.NOT_FOUND);
	});
});

done();
