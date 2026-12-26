// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, log, service } from 'nuci.app.privoxy';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-privoxy-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	mkdir(dir + '/var', 0o755);
	mkdir(dir + '/var/run', 0o755);
	mkdir(dir + '/var/log', 0o755);
	mkdir(dir + '/proc', 0o755);
	mkdir(dir + '/proc/4242', 0o755);
	writefile(dir + '/etc/init.d/privoxy', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/privoxy', 'bin');
	symlink('../init.d/privoxy', dir + '/etc/rc.d/S95privoxy');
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

test('status: verifies pidfile against /proc/<pid>/cmdline', () => {
	with_root('status', (root) => {
		writefile(root + '/var/run/privoxy.pid', '4242\n');
		writefile(root + '/proc/4242/cmdline', '/usr/sbin/privoxy\0--pidfile\0/var/run/privoxy.pid\0');
		let st = status({ root, uci: uci_stub({}) });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 4242);

		writefile(root + '/proc/4242/cmdline', '/bin/sleep\060\0');
		let stale = status({ root, uci: uci_stub({}) });
		eq(stale.running, false);
		eq(stale.pid, null);
	});
});

test('log: reads bounded log tail and refuses symlink/traversal', () => {
	with_root('log', (root) => {
		writefile(root + '/var/log/privoxy.log', '2026 Info: Privoxy version 4.0.0\n2026 Info: Listening on 127.0.0.1:8118\n');
		let res = log({ root, uci: uci_stub({}) });
		eq(res.path, '/var/log/privoxy.log');
		eq(length(res.lines), 2);
		eq(res.truncated, false);

		// A long log shows its end, starting with a whole line.
		let long = '';
		for (let i = 0; i < 4000; i++)
			long += sprintf('2026 Info: line %d of the test\n', i);
		writefile(root + '/var/log/privoxy.log', long);
		let tail = log({ root, uci: uci_stub({}) });
		eq(tail.truncated, true);
		eq([ length(tail.lines), tail.lines[199] ], [ 200, '2026 Info: line 3999 of the test' ]);

		// The settings must not open other files to whoever may write them.
		writefile(root + '/etc/shadow', 'root:secret\n');
		for (let at in [
			[ '/var/log', '../shadow' ], [ '/etc', 'shadow' ], [ '/var/log/../../etc', 'shadow' ],
			[ '/var/log\n/etc', 'shadow' ], [ '/var/logs', 'x' ]
		]) {
			let bad = log({
				root,
				uci: uci_stub({ privoxy: { privoxy: { '.type': 'privoxy', logdir: at[0], logfile: at[1] } } })
			});
			eq([ bad.path, bad.lines ], [ '', [] ]);
		}

		symlink('/etc/passwd', root + '/var/log/sym.log');
		let sym = log({
			root,
			uci: uci_stub({
				privoxy: { privoxy: { '.type': 'privoxy', '.name': 'privoxy', logdir: '/var/log', logfile: 'sym.log' } }
			})
		});
		eq(sym.lines, []);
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
		eq(spawned[0], [ RUNNER, 'privoxy', '/etc/init.d/privoxy', 'start' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
