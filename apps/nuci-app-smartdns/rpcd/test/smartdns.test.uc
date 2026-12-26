// SPDX-License-Identifier: Apache-2.0
'use strict';

import { chmod, lstat, mkdir, mkdtemp, readfile, symlink, unlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, get_file, write_file, service } from 'nuci.app.smartdns';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-smartdns-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/etc/smartdns', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	writefile(dir + '/etc/init.d/smartdns', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/smartdns', 'bin');
	writefile(dir + '/etc/smartdns/custom.conf', '# custom\n');
	symlink('../init.d/smartdns', dir + '/etc/rc.d/S19smartdns');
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

test('status: reports procd state and dnsmasq forwarding match', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				smartdns: { instances: { smartdns: { running: true, pid: 6053 } } }
			}
		});
		let uci = uci_stub({
			smartdns: {
				cfg0: { '.type': 'smartdns', port: '6053', auto_set_dnsmasq: '1' }
			},
			dhcp: {
				cfg0: { '.type': 'dnsmasq', server: [ '127.0.0.1#6053' ] }
			}
		});
		let st = status({ root, ubus, uci });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 6053);
		eq(st.dnsmasq_forwarded, true);

		// The init script forwards dnsmasq unless the option is 0.
		let unset = uci_stub({
			smartdns: { cfg0: { '.type': 'smartdns', port: '6053' } },
			dhcp: { cfg0: { '.type': 'dnsmasq' } }
		});
		eq(status({ root, ubus, uci: unset }).dnsmasq_forwarded, false);
		let off = uci_stub({
			smartdns: { cfg0: { '.type': 'smartdns', port: '6053', auto_set_dnsmasq: '0' } },
			dhcp: { cfg0: { '.type': 'dnsmasq' } }
		});
		eq(status({ root, ubus, uci: off }).dnsmasq_forwarded, null);
	});
});

test('files: reads/writes allowlisted config files and refuses unknown names or symlinks', () => {
	with_root('files', (root) => {
		let r = get_file({ root }, 'custom');
		eq(r.content, '# custom\n');
		let missing = get_file({ root }, 'address');
		eq(missing.content, '');
		let w = write_file({ root }, 'address', 'address /test.lan/10.0.0.1\r\n');
		eq(w.ok, true);
		eq(readfile(root + '/etc/smartdns/address.conf'), 'address /test.lan/10.0.0.1\n');
		eq(get_file({ root }, 'shadow'), STATUS.INVALID_ARGUMENT);
		eq(write_file({ root }, 'shadow', 'x'), STATUS.INVALID_ARGUMENT);
		eq(write_file({ root }, 'custom', 'bad\0byte'), STATUS.INVALID_ARGUMENT);

		// An emptied file is saved as such, and a file keeps its mode.
		chmod(root + '/etc/smartdns/custom.conf', 0o600);
		eq(write_file({ root }, 'custom', '').ok, true);
		eq(readfile(root + '/etc/smartdns/custom.conf'), '');
		eq(lstat(root + '/etc/smartdns/custom.conf').mode & 0o777, 0o600);

		// Never more than one /ubus request can carry back.
		let long = '';
		while (length(long) <= 61440)
			long += 'domain.example\n';
		eq(write_file({ root }, 'block', long), STATUS.INVALID_ARGUMENT);
		writefile(root + '/etc/smartdns/domain-block.list', long);
		let cut = get_file({ root }, 'block');
		eq(cut.truncated, true);
		eq(length(cut.content), 61440);

		unlink(root + '/etc/smartdns/custom.conf');
		symlink('/etc/passwd', root + '/etc/smartdns/custom.conf');
		eq(get_file({ root }, 'custom'), STATUS.PERMISSION_DENIED);
		eq(write_file({ root }, 'custom', '# x\n'), STATUS.PERMISSION_DENIED);
	});
});

test('service: validates strict action allowlist including updatefiles', () => {
	with_root('service', (root) => {
		let spawned = [];
		let ctx = {
			root,
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			}
		};
		for (let a in [ 'start', 'stop', 'restart', 'reload', 'enable', 'disable', 'updatefiles' ])
			service(ctx, a);
		eq(length(spawned), 7);
		eq(spawned[6], [ RUNNER, 'smartdns', '/etc/init.d/smartdns', 'updatefiles' ]);
		eq(service(ctx, 'invalid'), STATUS.INVALID_ARGUMENT);
	});
});

done();
