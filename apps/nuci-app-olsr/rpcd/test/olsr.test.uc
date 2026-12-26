// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, info, service } from 'nuci.app.olsr';
import { RUNNER } from 'nuci.job';

// Recorded from olsrd 2024.06.09-r4 in a five-node mesh; one link works one way only.
const JSONINFO = readfile(getenv('NUCI_TEST_DIR') + '/../../apps/nuci-app-olsr/rpcd/test/fixtures/jsoninfo.json');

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
		eq(st.v4.jsoninfo, true);
		eq(st.v6.jsoninfo, false);
		eq(st.v6.running, false);
		eq(st.v6.port, 9090);
		eq(st.has_ipip, true);
		eq(st.plugins, [ 'olsrd_jsoninfo.so.1.1', 'olsrd_txtinfo.so.1.1' ]);
		eq(st.networks, [ 'lan', 'mesh0' ]);
	});
});

function mesh(root, run) {
	return {
		root,
		run,
		ubus: {
			call: (obj, method, args) => ({
				[args.name]: { instances: { instance1: { running: true, pid: 100 } } }
			})
		},
		uci: uci_stub({
			olsrd: {
				p0: { '.type': 'LoadPlugin', '.name': 'p0', library: 'olsrd_jsoninfo.so.1.1' },
				p1: { '.type': 'LoadPlugin', '.name': 'p1', library: 'olsrd_nameservice.so.0.4', hosts_file: '/var/run/hosts_olsr' }
			},
			olsrd6: {
				p0: { '.type': 'LoadPlugin', '.name': 'p0', library: 'olsrd_jsoninfo.so.1.1', port: '9091' },
				p1: { '.type': 'LoadPlugin', '.name': 'p1', library: 'olsrd_jsoninfo.so.1.1', port: '9092', ignore: '1' }
			}
		})
	};
}

test('info: projects what jsoninfo reports and resolves nameservice hosts', () => {
	with_root('info', (root) => {
		writefile(root + '/var/run/hosts_olsr', '# comment\n10.99.1.2 node2.olsr\n');
		let calls = [];
		let res = info(mesh(root, (argv) => {
			push(calls, argv);
			return index(argv[-1], '9090') > 0 ? JSONINFO : 'error: 404 Not Found';
		}));
		eq(map(calls, (argv) => argv[-1]), [
			'http://127.0.0.1:9090/interfaces/links/routes/hna/mid/topology',
			'http://[::1]:9091/interfaces/links/routes/hna/mid/topology'
		]);
		eq(res.v4.interfaces[0], {
			name: 'nucimesh0', up: true, address: '10.99.0.1',
			netmask: '255.255.255.0', mtu: 1472, mode: 'mesh'
		});
		eq(res.v4.links[0], { local: '10.99.0.1', remote: '10.99.0.2', lq: 1.0, nlq: 1.0, etx: 1.0 });
		eq(res.v4.links[1].etx, 4194304.0);
		eq(res.v4.routes[0], {
			destination: '0.0.0.0/0', gateway: '10.99.0.2', hops: 3, etx: 3.0, interface: 'nucimesh0'
		});
		eq(res.v4.hna[0], { destination: '192.168.1.0/24', gateway: '10.99.0.1' });
		eq(res.v4.mid[0], { address: '10.99.1.2', aliases: [ '10.99.2.1' ] });
		eq(res.v4.topology[0].last_hop, '10.99.0.1');
		eq(res.v4.truncated, false);
		eq(res.v6, null);
		eq(res.hosts, { '10.99.1.2': 'node2.olsr' });
	});
});

test('info: caps long tables and survives replies that are not jsoninfo', () => {
	with_root('bounds', (root) => {
		let routes = [];
		for (let i = 0; i < 600; i++)
			push(routes, { destination: '10.0.0.0', genmask: 8, gateway: null, metric: 'x' });
		let res = info(mesh(root, () => sprintf('%J', { routes, links: 'no', mid: [ null, {} ] })));
		eq(length(res.v4.routes), 512);
		eq(res.v4.routes[0], { destination: '10.0.0.0/8', gateway: '', hops: null, etx: null, interface: '' });
		eq(res.v4.links, []);
		eq(res.v4.mid, [ { address: '', aliases: [] } ]);
		eq(res.v4.truncated, true);
		eq(info(mesh(root, () => null)).v4, null);
		eq(info(mesh(root, () => '[1]')).v4, null);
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
		for (let text in [ 'stop\n', 'stop\nstart', '\nstop' ])
			eq(service(ctx, 'olsrd', text), STATUS.INVALID_ARGUMENT);
		eq(service(ctx, 'olsrd\nolsrd6', 'stop'), STATUS.INVALID_ARGUMENT);
	});
});

done();
