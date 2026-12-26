// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, symlink, unlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, rules, write_rules, service } from 'nuci.app.qosify';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-qosify-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/etc/qosify', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	writefile(dir + '/etc/init.d/qosify', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/qosify', 'bin');
	writefile(dir + '/etc/qosify/00-defaults.conf', 'tcp:53\tvoice\n');
	symlink('../init.d/qosify', dir + '/etc/rc.d/S19qosify');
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

test('status: reports procd state, qosify status/stats/entries and networks', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				qosify: { instances: { instance1: { running: true, pid: 777 } } }
			},
			'qosify.status': {
				interfaces: { wan: { active: true, ifname: 'eth1', ingress: true, egress: true } },
				devices: {}
			},
			'qosify.get_stats': {
				voice: { packets: 10, bytes: 1200 }
			},
			'qosify.dump': {
				entries: [ { type: 'udp_port', addr: '53', dscp: 'voice', file: true, user: false } ]
			}
		});
		let uci = uci_stub({
			network: {
				loopback: { '.type': 'interface', '.name': 'loopback' },
				wan: { '.type': 'interface', '.name': 'wan' }
			}
		});
		let st = status({ root, ubus, uci });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 777);
		eq(st.qosify_status.interfaces.wan.active, true);
		eq(length(st.entries), 1);
		eq(st.entries[0].addr, '53');
		eq(st.networks, [ 'wan' ]);
	});
});

test('rules: reads and writes 00-defaults.conf safely and refuses symlinks', () => {
	with_root('rules', (root) => {
		let r = rules({ root });
		eq(r.content, 'tcp:53\tvoice\n');
		let w = write_rules({ root }, 'tcp:53\tvoice\r\nudp:53\tvoice');
		eq(w.ok, true);
		eq(readfile(root + '/etc/qosify/00-defaults.conf'), 'tcp:53\tvoice\nudp:53\tvoice\n');
		eq(write_rules({ root }, 'bad\0byte'), STATUS.INVALID_ARGUMENT);

		let large = 'tcp:53\tvoice\n';
		while (length(large) <= 65536)
			large += large;
		writefile(root + '/etc/qosify/00-defaults.conf', large);
		eq(rules({ root }).truncated, true);
		eq(write_rules({ root }, 'tcp:53\tvoice\n'), STATUS.NOT_SUPPORTED);
		eq(length(readfile(root + '/etc/qosify/00-defaults.conf')), length(large));

		unlink(root + '/etc/qosify/00-defaults.conf');
		symlink('/etc/passwd', root + '/etc/qosify/00-defaults.conf');
		eq(rules({ root }), STATUS.NOT_FOUND);
		eq(write_rules({ root }, 'tcp:53\tvoice\n'), STATUS.PERMISSION_DENIED);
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
		eq(spawned[0], [ RUNNER, 'qosify', '/etc/init.d/qosify', 'start' ]);
		for (let bad in [ 'invalid', 'start\nstop', 'stop\n', '' ])
			eq(service(ctx, bad), STATUS.INVALID_ARGUMENT);
	});
});

done();
