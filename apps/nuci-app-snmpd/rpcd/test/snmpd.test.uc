// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, unlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, mib, service } from 'nuci.app.snmpd';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-snmpd-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/lib', 0o755);
	mkdir(dir + '/lib/apk', 0o755);
	mkdir(dir + '/lib/apk/packages', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	mkdir(dir + '/usr/share', 0o755);
	mkdir(dir + '/usr/share/snmp', 0o755);
	mkdir(dir + '/usr/share/snmp/mibs', 0o755);
	writefile(dir + '/etc/init.d/snmpd', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/snmpd', 'bin');
	writefile(dir + '/lib/apk/packages/snmpd-ssl.list', '/usr/sbin/snmpd\n');
	writefile(dir + '/usr/share/snmp/mibs/SNMPv2-MIB.txt', 'SNMPv2-MIB DEFINITIONS ::= BEGIN\nEND\n');
	// Definitions the MIB files import; not every name ends in "MIB".
	writefile(dir + '/usr/share/snmp/mibs/SNMPv2-SMI.txt', 'SNMPv2-SMI DEFINITIONS ::= BEGIN\nEND\n');
	writefile(dir + '/usr/share/snmp/mibs/.index', 'ignore\n');
	symlink('/etc/passwd', dir + '/usr/share/snmp/mibs/BAD-MIB.txt');
	symlink('../init.d/snmpd', dir + '/etc/rc.d/S99snmpd');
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

test('status: reports procd state, SSL/v3 support and regular MIB files only', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				snmpd: { instances: { instance1: { running: true, pid: 1610 } } }
			}
		});
		let st = status({ root, ubus });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 1610);
		eq(st.has_ssl_v3, true);
		eq(st.mibs, [ 'SNMPv2-MIB.txt', 'SNMPv2-SMI.txt' ]);
		unlink(root + '/lib/apk/packages/snmpd-ssl.list');
		eq(status({ root, ubus }).has_ssl_v3, false);
	});
});

test('mib: downloads valid regular MIB files and rejects traversal or symlinks', () => {
	with_root('mib', (root) => {
		let res = mib({ root }, 'SNMPv2-MIB.txt');
		eq(res.name, 'SNMPv2-MIB.txt');
		eq(res.truncated, false);
		eq(mib({ root }, '../etc/passwd'), STATUS.INVALID_ARGUMENT);
		eq(mib({ root }, 'SNMPv2-SMI.txt').truncated, false);
		eq(mib({ root }, '.index'), STATUS.INVALID_ARGUMENT);
		eq(mib({ root }, 'a/b.txt'), STATUS.INVALID_ARGUMENT);
		eq(mib({ root }, 'a..txt'), STATUS.INVALID_ARGUMENT);
		eq(mib({ root }, 'SNMPv2-MIB.txt\nx.txt'), STATUS.INVALID_ARGUMENT);
		eq(mib({ root }, '../x\nSNMPv2-MIB.txt'), STATUS.INVALID_ARGUMENT);
		eq(mib({ root }, 'BAD-MIB.txt'), STATUS.PERMISSION_DENIED);
		eq(mib({ root }, 'MISSING-MIB.txt'), STATUS.NOT_FOUND);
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
		eq(spawned[0], [ RUNNER, 'snmpd', '/etc/init.d/snmpd', 'start' ]);
		for (let a in [ 'invalid', 'start\nstop' ])
			eq(service(ctx, a), STATUS.INVALID_ARGUMENT);
	});
});

done();
