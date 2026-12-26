// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, writefile, symlink } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { status, service, read_mapping } from 'nuci.app.natmap';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-natmap-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 448);
	mkdir(dir + '/etc/rc.d', 448);
	mkdir(dir + '/var', 448);
	mkdir(dir + '/var/run', 448);
	mkdir(dir + '/var/run/natmap', 448);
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

test('status: reads running instances, per-PID mapping JSON and network interfaces', () => {
	with_root('status', (root) => {
		symlink('../init.d/natmap', root + '/etc/rc.d/S99natmap');
		writefile(
			root + '/var/run/natmap/1234.json',
			'{"ip":"203.0.113.10","port":45678,"inner_port":18080,"protocol":"udp","extra":"ignored"}'
		);
		let ubus = ubus_stub({
			'service.list': {
				natmap: {
					instances: {
						cfg0142f7: { running: true, pid: 1234 },
						cfg0242f7: { running: false, pid: 5678 }
					}
				}
			},
			'network.interface.dump': {
				interface: [
					{ interface: 'lan' },
					{ interface: 'wan' },
					{ interface: 'bad;name' }
				]
			}
		});
		let st = status({ root, ubus });
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.interfaces, [ 'lan', 'wan' ]);
		eq(st.instances.cfg0142f7, {
			running: true,
			pid: 1234,
			ip: '203.0.113.10',
			port: 45678,
			inner_port: 18080,
			protocol: 'udp'
		});
		eq(st.instances.cfg0242f7, {
			running: false,
			pid: null,
			ip: null,
			port: null,
			inner_port: null,
			protocol: null
		});
	});
});

test('read_mapping: rejects symlinks, malformed JSON, invalid IPs and oversized files', () => {
	with_root('mapping', (root) => {
		symlink('/etc/passwd', root + '/var/run/natmap/10.json');
		eq(read_mapping({ root }, 10), null);

		writefile(root + '/var/run/natmap/11.json', 'not-json');
		eq(read_mapping({ root }, 11), null);

		writefile(root + '/var/run/natmap/12.json', '{"ip":"not-an-ip","port":99999,"inner_port":-1,"protocol":"icmp"}');
		eq(read_mapping({ root }, 12), { ip: null, port: null, inner_port: null, protocol: null });

		eq(read_mapping({ root }, -5), null);
		eq(read_mapping({ root }, '12'), null);
	});
});

test('service: enforces strict action allowlist and spawns detached job', () => {
	with_root('service', (root) => {
		let spawned = [];
		let ctx = {
			root,
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		};
		for (let a in [ 'start', 'stop', 'restart', 'enable', 'disable' ])
			service(ctx, a);
		eq(
			spawned,
			map([ 'start', 'stop', 'restart', 'enable', 'disable' ], (a) => [
				RUNNER,
				'natmap',
				'/etc/init.d/natmap',
				a
			])
		);
		for (let bad in [ null, 1, {}, 'reload', 'start; id', 'start\n', 'start\nid', '__proto__' ])
			eq(service(ctx, bad), 2);
		eq(length(spawned), 5);
	});
});

done();
