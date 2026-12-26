// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, service } from 'nuci.app.qos';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-qos-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/bin', 0o755);
	mkdir(dir + '/tmp', 0o755);
	writefile(dir + '/etc/init.d/qos', '#!/bin/sh\n');
	writefile(dir + '/usr/bin/qos-start', '#!/bin/sh\n');
	symlink('../init.d/qos', dir + '/etc/rc.d/S50qos');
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

test('status: reports installed/boot flags, networks, DHCP hosts and active tc qdiscs', () => {
	with_root('status', (root) => {
		writefile(root + '/tmp/dhcp.leases', '1796599999 aa:bb:cc:dd:ee:ff 192.168.1.50 laptop *\n');
		let uci = uci_stub({
			network: {
				loopback: { '.type': 'interface', '.name': 'loopback' },
				wan: { '.type': 'interface', '.name': 'wan' },
				lan: { '.type': 'interface', '.name': 'lan' }
			}
		});
		let asked = null;
		let st = status({
			root,
			uci,
			run: (argv) => {
				asked = argv;
				return 'qdisc hfsc 1: dev eth1 root refcnt 2 default 30\nqdisc noqueue 0: dev lo root\n' +
					'qdisc ingress ffff: dev eth1 parent ffff:fff1 ----\nqdisc fq_codel 0: dev eth0 root\n';
			}
		});
		// 25.12 has tc in /sbin only.
		eq(asked, [ '/sbin/tc', 'qdisc', 'show' ]);
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.networks, [ 'wan', 'lan' ]);
		eq(st.hosts, [ { ip: '192.168.1.50', mac: 'aa:bb:cc:dd:ee:ff', hostname: 'laptop' } ]);
		eq(st.active_qdiscs, [
			'qdisc hfsc 1: dev eth1 root refcnt 2 default 30',
			'qdisc ingress ffff: dev eth1 parent ffff:fff1 ----'
		]);
	});
});

test('status: the default queues of the kernel do not count as active QoS', () => {
	with_root('idle', (root) => {
		let run = () => 'qdisc fq_codel 0: dev eth0 root refcnt 2\nqdisc fq_codel 0: dev ifb-dns root\n';
		eq(status({ root, uci: uci_stub({}), run }).active_qdiscs, []);
	});
});

test('service: validates strict action allowlist and routes stop to qos-stop', () => {
	with_root('service', (root) => {
		let spawned = [];
		let ctx = {
			root,
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		};
		service(ctx, 'start');
		service(ctx, 'stop');
		service(ctx, 'reload');
		eq(spawned, [
			[ RUNNER, 'qos', '/etc/init.d/qos', 'start' ],
			[ RUNNER, 'qos', '/usr/bin/qos-stop' ],
			[ RUNNER, 'qos', '/etc/init.d/qos', 'reload' ]
		]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
