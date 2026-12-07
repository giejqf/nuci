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

test('status: reports server/relay procd state and logical networks', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				'pppoe-server': { instances: { instance1: { running: true, pid: 4444 } } }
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
		eq(st.server.installed, true);
		eq(st.server.enabled, true);
		eq(st.server.running, true);
		eq(st.server.pids, [ 4444 ]);
		eq(st.relay.installed, false);
		eq(st.relay.running, false);
		eq(st.networks, [ 'lan', 'wan' ]);
	});
});

test('service: validates target/action allowlists and missing relay init', () => {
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
			service(ctx, 'server', a);
		eq(length(spawned), 6);
		eq(spawned[0], [ RUNNER, 'rp-pppoe-server', '/etc/init.d/pppoe-server', 'start' ]);
		eq(service(ctx, 'relay', 'start'), STATUS.NOT_FOUND);
		eq(service(ctx, 'bad', 'start'), STATUS.INVALID_ARGUMENT);
		eq(service(ctx, 'server', 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
