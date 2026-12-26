// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, symlink, unlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, template, write_template, service } from 'nuci.app.samba4';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-samba4-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/etc/samba', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	writefile(dir + '/etc/init.d/samba4', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/smbd', 'bin');
	writefile(dir + '/etc/samba/smb.conf.template', '[global]\n\tworkgroup = |WORKGROUP|\n');
	symlink('/var/etc/smb.conf', dir + '/etc/samba/smb.conf');
	symlink('../init.d/samba4', dir + '/etc/rc.d/S98samba4');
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

test('status: reports procd state, smbd version, helper daemons and networks', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				samba4: { instances: { smbd: { running: true, pid: 4450 } } }
			}
		});
		let uci = uci_stub({
			network: {
				loopback: { '.type': 'interface', '.name': 'loopback' },
				lan: { '.type': 'interface', '.name': 'lan' }
			}
		});
		let st = status({ root, ubus, uci, run: () => 'Version 4.22.7\n' });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 4450);
		eq(st.version, 'Version 4.22.7');
		eq(st.has_nmbd, false);
		eq(st.custom_smb_conf, false);
		eq(st.networks, [ 'lan' ]);
	});
});

test('template: reads/writes smb.conf.template safely and refuses symlinks', () => {
	with_root('tmpl', (root) => {
		let r = template({ root });
		eq(r.content, '[global]\n\tworkgroup = |WORKGROUP|\n');
		let w = write_template({ root }, '[global]\r\n\tworkgroup = |WORKGROUP|');
		eq(w.ok, true);
		eq(readfile(root + '/etc/samba/smb.conf.template'), '[global]\n\tworkgroup = |WORKGROUP|\n');
		eq(write_template({ root }, ''), STATUS.INVALID_ARGUMENT);
		eq(write_template({ root }, 'bad\0byte'), STATUS.INVALID_ARGUMENT);

		unlink(root + '/etc/samba/smb.conf.template');
		symlink('/etc/passwd', root + '/etc/samba/smb.conf.template');
		eq(template({ root }), STATUS.NOT_FOUND);
		eq(write_template({ root }, '[global]\n'), STATUS.PERMISSION_DENIED);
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
		eq(spawned[0], [ RUNNER, 'samba4', '/etc/init.d/samba4', 'start' ]);
		for (let a in [ 'invalid', 'start\nreboot', '', null ])
			eq(service(ctx, a), STATUS.INVALID_ARGUMENT);
		eq(length(spawned), 6);
	});
});

done();
