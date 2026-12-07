// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, service } from 'nuci.app.omcproxy';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-omcproxy-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	writefile(dir + '/etc/init.d/omcproxy', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/omcproxy', 'bin');
	symlink('../init.d/omcproxy', dir + '/etc/rc.d/S99omcproxy');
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

test('status: reports procd state, active proxies and logical networks', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				omcproxy: {
					instances: {
						instance1: {
							running: true,
							pid: 888,
							command: [ '/usr/sbin/omcproxy', 'eth1,br-lan,scope=global' ]
						}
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
		eq(st.pid, 888);
		eq(st.active_proxies, [ 'eth1,br-lan,scope=global' ]);
		eq(st.networks, [ 'lan', 'wan' ]);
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
		eq(spawned[0], [ RUNNER, 'omcproxy', '/etc/init.d/omcproxy', 'start' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
