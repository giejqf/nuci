// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, info, service } from 'nuci.app.olsr';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-olsr-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/etc/modules.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	mkdir(dir + '/usr/lib', 0o755);
	mkdir(dir + '/var', 0o755);
	mkdir(dir + '/var/run', 0o755);
	writefile(dir + '/etc/init.d/olsrd', '#!/bin/sh\n');
	writefile(dir + '/etc/init.d/olsrd6', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/olsrd', 'bin');
	writefile(dir + '/usr/lib/olsrd_jsoninfo.so.1.1', 'so');
	writefile(dir + '/usr/lib/olsrd_txtinfo.so.1.1', 'so');
	symlink('../init.d/olsrd', dir + '/etc/rc.d/S65olsrd');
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

test('status: reports olsrd/olsrd6 state, installed plugins, networks and ipip module', () => {
	with_root('status', (root) => {
		writefile(root + '/etc/modules.d/30-ipip', 'ipip\n');
		let ubus = {
			call: (obj, method, args) => {
				if (obj == 'service' && method == 'list' && args?.name == 'olsrd')
					return { olsrd: { instances: { instance1: { running: true, pid: 4321 } } } };
				return {};
			}
		};
		let uci = uci_stub({
			olsrd: {
				p0: { '.type': 'LoadPlugin', '.name': 'p0', library: 'olsrd_jsoninfo.so.1.1', port: '9091' }
			},
			network: {
				loopback: { '.type': 'interface', '.name': 'loopback' },
				lan: { '.type': 'interface', '.name': 'lan' },
				mesh0: { '.type': 'interface', '.name': 'mesh0' }
			}
		});
		let st = status({ root, ubus, uci });
		eq(st.v4.installed, true);
		eq(st.v4.enabled, true);
		eq(st.v4.running, true);
		eq(st.v4.pid, 4321);
		eq(st.v4.port, 9091);
		eq(st.v6.running, false);
		eq(st.v6.port, 9090);
		eq(st.has_ipip, true);
		eq(st.plugins, [ 'olsrd_jsoninfo.so.1.1', 'olsrd_txtinfo.so.1.1' ]);
		eq(st.networks, [ 'lan', 'mesh0' ]);
	});
});

test('info: queries running daemon jsoninfo and resolves nameservice hosts safely', () => {
	with_root('info', (root) => {
		writefile(root + '/var/run/hosts_olsr', '# comment\n192.168.1.2 node2.olsr\n');
		let ubus = {
			call: (obj, method, args) => (
				obj == 'service' && method == 'list' && args?.name == 'olsrd'
					? { olsrd: { instances: { instance1: { running: true, pid: 100 } } } }
					: {}
			)
		};
		let uci = uci_stub({
			olsrd: {
				p0: { '.type': 'LoadPlugin', '.name': 'p0', library: 'olsrd_jsoninfo.so.1.1', port: '9090' },
				p1: { '.type': 'LoadPlugin', '.name': 'p1', library: 'olsrd_nameservice.so.0.4', hosts_file: '/var/run/hosts_olsr' }
			}
		});
		let calls = [];
		let res = info({
			root,
			ubus,
			uci,
			query: (proto, port, tbl) => {
				push(calls, [ proto, port, tbl ]);
				return { interfaces: [ { name: 'br-lan' } ] };
			}
		}, 'all');
		eq(calls, [ [ 4, 9090, 'all' ] ]);
		eq(res.v4.interfaces[0].name, 'br-lan');
		eq(res.v6, null);
		eq(res.hosts, { '192.168.1.2': 'node2.olsr' });
		eq(info({ root, ubus, uci }, 'invalid-table'), STATUS.INVALID_ARGUMENT);
	});
});

test('service: validates target and action allowlists', () => {
	with_root('service', (root) => {
		let spawned = [];
		let ctx = {
			root,
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		};
		service(ctx, 'olsrd', 'restart');
		service(ctx, 'olsrd6', 'stop');
		eq(spawned, [
			[ RUNNER, 'olsr', '/etc/init.d/olsrd', 'restart' ],
			[ RUNNER, 'olsr', '/etc/init.d/olsrd6', 'stop' ]
		]);
		eq(service(ctx, 'other', 'start'), STATUS.INVALID_ARGUMENT);
		eq(service(ctx, 'olsrd', 'bogus'), STATUS.INVALID_ARGUMENT);
	});
});

done();
