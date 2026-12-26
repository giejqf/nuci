// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { RUNNER } from 'nuci.job';
import { status, service } from 'nuci.app.transmission';

const PID = 7272;
const FIELDS = '(ujail) S 1 1 1 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0';

function with_root(name, fn) {
	let root = mkdtemp(`/tmp/nuci-transmission-${name}-XXXXXX`);

	for (let d in [ 'etc', 'etc/config', 'etc/init.d', 'etc/rc.d', 'proc', `proc/${PID}`, 'usr', 'usr/bin',
		'usr/share', 'usr/share/transmission', 'usr/share/transmission/public_html' ])
		mkdir(`${root}/${d}`, 0o755);

	let err = null;

	try {
		fn(root);
	} catch (e) {
		err = e;
	}

	system([ 'rm', '-rf', root ]);

	if (err)
		die(err);
}

function install(root) {
	writefile(`${root}/etc/config/transmission`, 'config transmission\n');
	writefile(`${root}/etc/init.d/transmission`, '#!/bin/sh\n');
	writefile(`${root}/etc/rc.d/S99transmission`, '');
	writefile(`${root}/usr/bin/transmission-daemon`, '');
}

// The daemon started one second after `btime`.
function started_at(root, btime) {
	writefile(`${root}/proc/stat`, `cpu 1 2 3\nbtime ${btime}\n`);
	writefile(`${root}/proc/${PID}/stat`, `${PID} ${FIELDS} 100 0\n`);
}

function context_of(root, options, running) {
	return {
		root,
		uci: uci_stub({ transmission: { main: { '.type': 'transmission', ...options } } }),
		ubus: ubus_stub({
			'service.list': { transmission: { instances: running ? { instance1: { running: true, pid: PID } } : {} } }
		}),
	};
}

test('status: procd state, committed port and web interface', () => {
	with_root('status', (root) => {
		install(root);
		writefile(`${root}/usr/share/transmission/public_html/index.html`, '<html></html>');
		started_at(root, 1000);

		let st = status(context_of(root, { enabled: '1', rpc_port: '9095' }, true));

		eq([ st.installed, st.enabled, st.running, st.pid ], [ true, true, true, PID ]);
		eq([ st.active, st.web_installed, st.rpc_port ], [ true, true, 9095 ]);
	});
});

test('status: a missing package, an off switch and an invalid port', () => {
	with_root('absent', (root) => {
		let st = status(context_of(root, { enabled: '0', rpc_port: '70000' }, false));

		eq([ st.installed, st.enabled, st.running, st.pid ], [ false, false, false, null ]);
		eq([ st.active, st.web_installed, st.rpc_port, st.restart_needed ], [ false, false, 9091, false ]);
	});
});

test('status: settings written after the daemon started need a restart', () => {
	with_root('restart', (root) => {
		install(root);
		started_at(root, 1000);
		eq(status(context_of(root, { enabled: '1' }, true)).restart_needed, true);
		eq(status(context_of(root, { enabled: '1' }, false)).restart_needed, false);
		started_at(root, time() + 60);
		eq(status(context_of(root, { enabled: '1' }, true)).restart_needed, false);
	});
});

test('service: only the actions the stock init script really has', () => {
	let spawned = [];
	let ctx = { root: '/nonexistent', spawn: (argv) => { push(spawned, argv); return 0; } };

	for (let a in [ 'start', 'stop', 'restart', 'enable', 'disable' ])
		service(ctx, a);

	eq(length(spawned), 5);
	eq(spawned[0], [ RUNNER, 'transmission', '/etc/init.d/transmission', 'start' ]);

	for (let a in [ 'reload', 'start;reboot', 'start\nreboot', '', null, 1 ])
		eq(service(ctx, a), STATUS.INVALID_ARGUMENT);

	eq(length(spawned), 5);
});

done();
