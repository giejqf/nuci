// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, service } from 'nuci.app.openwisp';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-openwisp-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	mkdir(dir + '/sys', 0o755);
	mkdir(dir + '/sys/class', 0o755);
	mkdir(dir + '/sys/class/net', 0o755);
	mkdir(dir + '/sys/class/net/lo', 0o755);
	mkdir(dir + '/sys/class/net/eth0', 0o755);
	mkdir(dir + '/sys/class/net/br-lan', 0o755);
	writefile(dir + '/etc/init.d/openwisp-config', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/openwisp-config', 'bin');
	symlink('../init.d/openwisp-config', dir + '/etc/rc.d/S99openwisp-config');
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

test('status: reports procd state, exit code, devices and networks without leaking command secrets', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				'openwisp-config': {
					instances: {
						instance1: {
							running: true,
							pid: 707,
							command: [ '/usr/sbin/openwisp-config', '--shared-secret', 'TOPSECRET' ]
						}
					}
				}
			}
		});
		let uci = uci_stub({
			network: {
				loopback: { '.type': 'interface', '.name': 'loopback' },
				lan: { '.type': 'interface', '.name': 'lan' }
			}
		});
		let st = status({ root, ubus, uci });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 707);
		eq(st.exit_code, null);
		eq(st.devices, [ 'br-lan', 'eth0' ]);
		eq(st.networks, [ 'lan' ]);
		eq(index(sprintf('%J', st), 'TOPSECRET') < 0, true);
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
		eq(spawned[0], [ RUNNER, 'openwisp', '/etc/init.d/openwisp-config', 'start' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
