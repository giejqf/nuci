// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { status, log, service } from 'nuci.app.nextdns';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-nextdns-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 448);
	mkdir(dir + '/etc/rc.d', 448);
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

test('status: reports procd running state, PID and boot flag', () => {
	with_root('status', (root) => {
		symlink('../init.d/nextdns', root + '/etc/rc.d/S21nextdns');
		let ubus = ubus_stub({
			'service.list': {
				nextdns: {
					instances: {
						instance1: { running: true, pid: 21289 }
					}
				}
			}
		});
		let st = status({ root, ubus });
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 21289);
		eq(st.job, { name: 'nextdns', running: false });

		let stopped = status({ root, ubus: ubus_stub({}) });
		eq(stopped.running, false);
		eq(stopped.pid, null);
	});
});

test('log: returns bounded filtered lines and handles missing logread output', () => {
	let calls = [];
	let res = log({
		run: (argv) => {
			push(calls, argv);
			return 'line1 nextdns\nline2 nextdns\n';
		}
	});
	eq(calls, [ [ '/sbin/logread', '-e', 'nextdns', '-l', '200' ] ]);
	eq(res, { lines: [ 'line1 nextdns', 'line2 nextdns' ], truncated: false });

	let empty = log({ run: () => null });
	eq(empty, { lines: [], truncated: false });

	let big = '';
	for (let i = 0; i < 250; i++)
		big += 'nextdns entry ' + i + '\n';
	let capped = log({ run: () => big });
	eq(length(capped.lines), 200);
	eq(capped.truncated, true);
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
				'nextdns',
				'/etc/init.d/nextdns',
				a
			])
		);
		for (let bad in [ null, 1, {}, 'reload', 'start; id', 'start\nstop', '__proto__' ])
			eq(service(ctx, bad), 2);
		eq(length(spawned), 5);
	});
});

done();
