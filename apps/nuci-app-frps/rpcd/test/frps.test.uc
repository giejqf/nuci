// SPDX-License-Identifier: Apache-2.0
'use strict';
import { mkdir, mkdtemp, readfile, rmdir, unlink, writefile } from 'fs';
import { test, eq, here, done } from 'harness';
import { ubus_stub } from 'stubs';
import { status, service } from 'nuci.app.frps';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-frps/rpcd/test/fixtures';
const svc = json(readfile(fixtures + '/service-list.json'));
function ctx(reply, spawned, rc) {
	return {
		root: fixtures + '/empty',
		ubus: ubus_stub({ 'service.list': reply }),
		spawn: (argv) => { push(spawned, argv); return rc ?? 0; },
	};
}
test('status: procd running flag, absent service and stopped instances', () => {
	eq(status(ctx(svc)).running, true);
	eq(status(ctx({})), { enabled: false, running: false, job: { name: 'frps', running: false } });
	eq(status(ctx({ frps: { instances: { one: { running: false } } } })).running, false);
});
test('status: only its own boot link counts', () => {
	let root = mkdtemp('/tmp/nuci-frps-test-XXXXXX');
	let dirs = [ `${root}/etc`, `${root}/etc/rc.d` ];
	for (let d in dirs)
		mkdir(d);
	let c = { ...ctx({}), root };

	writefile(`${root}/etc/rc.d/S99xfrps`, '');
	eq(status(c).enabled, false);
	writefile(`${root}/etc/rc.d/S99frps`, '');
	eq(status(c).enabled, true);
	for (let f in [ 'S99xfrps', 'S99frps' ])
		unlink(`${root}/etc/rc.d/${f}`);
	for (let d in [ dirs[1], dirs[0], root ])
		rmdir(d);
});
test('service: allowlist only, no argument or command injection', () => {
	let spawned = [];
	let c = ctx({}, spawned);
	for (let a in [ 'start', 'stop', 'restart', 'enable', 'disable' ])
		service(c, a);
	eq(spawned, map([ 'start', 'stop', 'restart', 'enable', 'disable' ], a => [ RUNNER, 'frps', '/etc/init.d/frps', a ]));
	for (let a in [ null, 1, {}, 'reload', 'start; reboot', '__proto__', 'constructor' ])
		eq(service(c, a), 2);
	eq(length(spawned), 5);
	eq(service(ctx({}, [], 16), 'start'), 6);
	eq(service(ctx({}, [], 1), 'start'), 9);
});
done();
