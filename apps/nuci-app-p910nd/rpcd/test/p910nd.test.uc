// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, service } from 'nuci.app.p910nd';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-p910nd-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	mkdir(dir + '/dev', 0o755);
	mkdir(dir + '/dev/usb', 0o755);
	writefile(dir + '/etc/init.d/p910nd', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/p910nd', 'bin');
	writefile(dir + '/dev/usb/lp0', '');
	symlink('../init.d/p910nd', dir + '/etc/rc.d/S99p910nd');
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

test('status: reports procd instances, discovered lp devices and interface addresses', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				p910nd: {
					instances: {
						instance1: {
							running: true,
							pid: 555,
							command: [ '/usr/sbin/p910nd', '-d', '-b', '-f', '/dev/usb/lp0', '0' ]
						}
					}
				}
			},
			'network.interface.dump': {
				interface: [
					{
						interface: 'lan',
						'ipv4-address': [ { address: '192.168.1.1' } ],
						'ipv6-address': [ { address: 'fd00::1' } ]
					}
				]
			}
		});
		let st = status({ root, ubus });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(length(st.instances), 1);
		eq(st.instances[0].pid, 555);
		eq(st.devices, [ '/dev/usb/lp0' ]);
		eq(st.addresses, [
			{ address: '192.168.1.1', iface: 'lan' },
			{ address: 'fd00::1', iface: 'lan' }
		]);
	});
});

test('service: enforces strict action allowlist', () => {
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
		eq(spawned[0], [ RUNNER, 'p910nd', '/etc/init.d/p910nd', 'start' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
