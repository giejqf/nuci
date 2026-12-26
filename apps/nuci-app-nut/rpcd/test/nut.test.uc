// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, writefile, symlink } from 'fs';
import { test, eq, done } from 'harness';
import { uci_stub } from 'stubs';
import { status, service, parse_upsc } from 'nuci.app.nut';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-nut-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 448);
	mkdir(dir + '/etc/rc.d', 448);
	mkdir(dir + '/lib', 448);
	mkdir(dir + '/lib/nut', 448);
	mkdir(dir + '/usr', 448);
	mkdir(dir + '/usr/sbin', 448);
	mkdir(dir + '/var', 448);
	mkdir(dir + '/var/etc', 448);
	mkdir(dir + '/var/etc/nut', 448);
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

test('status: reports services, installed drivers, SSL detection and live upsc telemetry', () => {
	with_root('status', (root) => {
		writefile(root + '/lib/nut/dummy-ups', 'bin');
		writefile(root + '/lib/nut/usbhid-ups', 'bin');
		writefile(root + '/usr/sbin/upsd', 'bin');
		writefile(root + '/usr/sbin/upsmon', 'bin');
		symlink('../init.d/nut-server', root + '/etc/rc.d/S70nut-server');
		symlink('../init.d/nut-cgi', root + '/etc/rc.d/S72nut-cgi');

		let uci = uci_stub({
			nut_server: {
				l1: { '.type': 'listen_address', address: '127.0.0.1', port: '3493' },
				labups: { '.type': 'driver', driver: 'dummy-ups', port: 'lab.dev' },
				u1: { '.type': 'user', username: 'admin', password: 'secret-nut-password' }
			}
		});
		let ubus = {
			call: (obj, method, args) => {
				if (obj == 'service' && method == 'list' && args?.name == 'nut-server')
					return {
						'nut-server': {
							instances: {
								labups: { running: true, pid: 1001 },
								upsd: { running: true, pid: 1002 }
							}
						}
					};
				if (obj == 'service' && method == 'list' && args?.name == 'nut-monitor')
					return {
						'nut-monitor': {
							instances: {
								upsmon: { running: true, pid: 1003 }
							}
						}
					};
				return {};
			}
		};
		let run = (argv) => {
			if (argv[0] == '/usr/bin/ldd')
				return '\tlibssl.so.3 => /usr/lib/libssl.so.3\n';
			if (argv[0] == '/usr/bin/upsc' && argv[1] == 'labups@127.0.0.1:3493')
				return 'battery.charge: 100\nups.status: OL\nups.model: Dummy UPS\nsecret.ignored: x\n';
			return null;
		};
		let st = status({ root, uci, ubus, run });
		eq(st.server.running, true);
		eq(st.server.enabled, true);
		eq(st.monitor, { running: true, enabled: false, pid: 1003 });
		eq(st.cgi, { enabled: true, published: false });
		eq(st.drivers, [ 'dummy-ups', 'usbhid-ups' ]);
		eq(st.ssl, { upsd: true, upsmon: true });
		eq(st.ups, [
			{
				name: 'labups',
				target: 'labups@127.0.0.1:3493',
				online: true,
				data: {
					'battery.charge': '100',
					'ups.status': 'OL',
					'ups.model': 'Dummy UPS'
				}
			}
		]);
		eq(index(sprintf('%J', st), 'secret-nut-password'), -1);
		writefile(root + '/var/etc/nut/hosts.conf', 'MONITOR labups@localhost "Lab"\n');
		eq(status({ root, uci, ubus, run }).cgi.published, true);
	});
});

test('parse_upsc: filters to known telemetry keys and handles empty/invalid input', () => {
	eq(parse_upsc(''), null);
	eq(parse_upsc('unknown.key: 1\n'), null);
	eq(parse_upsc('ups.status: OB DISCHRG\nups.load: 42\n'), {
		'ups.status': 'OB DISCHRG',
		'ups.load': '42'
	});
});

test('service: validates target and action allowlists strictly', () => {
	with_root('service', (root) => {
		let spawned = [];
		let ctx = {
			root,
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		};
		service(ctx, 'server', 'restart');
		service(ctx, 'monitor', 'start');
		service(ctx, 'cgi', 'reload');
		eq(spawned, [
			[ RUNNER, 'nut', '/etc/init.d/nut-server', 'restart' ],
			[ RUNNER, 'nut', '/etc/init.d/nut-monitor', 'start' ],
			[ RUNNER, 'nut', '/etc/init.d/nut-cgi', 'reload' ]
		]);
		for (let pair in [
			[ 'other', 'start' ],
			[ '__proto__', 'start' ],
			[ 'server', 'exec; id' ],
			[ 'server', 'start\n' ],
			[ 'server\n', 'start' ],
			[ null, 'start' ],
			[ 'server', null ]
		])
			eq(service(ctx, pair[0], pair[1]), 2);
		eq(length(spawned), 3);
	});
});

test('status: never asks upsc about names or addresses with a line break', () => {
	with_root('names', (root) => {
		let asked = [];
		let run = (argv) => {
			if (argv[0] == '/usr/bin/upsc')
				push(asked, argv[1]);
			return null;
		};
		let uci = uci_stub({
			nut_server: {
				l1: { '.type': 'listen_address', address: '10.0.0.1\n-x', port: '3493' },
				l2: { '.type': 'listen_address', address: '::1', port: '3493\n1' },
				'bad\nname': { '.type': 'driver', driver: 'dummy-ups' },
				good: { '.type': 'driver', driver: 'dummy-ups' }
			}
		});
		let ubus = {
			call: (obj, method, args) => ({
				[args.name]: { instances: { upsd: { running: true, pid: 7 } } }
			})
		};
		let st = status({ root, uci, ubus, run });
		eq(asked, [ 'good@[::1]' ]);
		eq(st.ups, [ { name: 'good', target: 'good@[::1]', online: false, data: {} } ]);
	});
});

done();
