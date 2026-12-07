// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, rmdir, symlink, unlink, writefile } from 'fs';
import { test, eq, ok, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import {
	status,
	template,
	write_template,
	service,
	disconnect,
	hash_password,
	parse_occtl_users
} from 'nuci.app.ocserv';

function mkroot() {
	let root = mkdtemp('/tmp/nuci-ocserv-test-XXXXXX');
	mkdir(`${root}/etc`, 0o755);
	mkdir(`${root}/etc/init.d`, 0o755);
	mkdir(`${root}/etc/rc.d`, 0o755);
	mkdir(`${root}/etc/ocserv`, 0o755);
	mkdir(`${root}/usr`, 0o755);
	mkdir(`${root}/usr/sbin`, 0o755);
	mkdir(`${root}/proc`, 0o755);
	mkdir(`${root}/proc/net`, 0o755);
	writefile(`${root}/etc/init.d/ocserv`, '#!/bin/sh\n');
	writefile(`${root}/usr/sbin/ocserv`, 'bin');
	writefile(`${root}/etc/rc.d/S50ocserv`, 'link');
	writefile(`${root}/proc/net/ipv6_route`, '');
	writefile(`${root}/etc/ocserv/ca.pem`, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n');
	writefile(`${root}/etc/ocserv/ocserv.conf.template`, 'tcp-port = |PORT|\n');
	return root;
}

function cleanup(root) {
	for (let p in [
		`${root}/etc/ocserv/ocserv.conf.template`,
		`${root}/etc/ocserv/ca.pem`,
		`${root}/etc/init.d/ocserv`,
		`${root}/etc/rc.d/S50ocserv`,
		`${root}/usr/sbin/ocserv`,
		`${root}/proc/net/ipv6_route`
	])
		unlink(p);
	for (let d in [
		`${root}/etc/ocserv`,
		`${root}/etc/init.d`,
		`${root}/etc/rc.d`,
		`${root}/etc`,
		`${root}/usr/sbin`,
		`${root}/usr`,
		`${root}/proc/net`,
		`${root}/proc`,
		root
	])
		rmdir(d);
}

test('status projects procd, occtl status/users, zones and public CA cert', () => {
	let root = mkroot();
	let res = status({
		root,
		ubus: ubus_stub({
			'service.list': {
				ocserv: {
					instances: {
						instance1: { running: true, pid: 1234 }
					}
				}
			}
		}),
		uci: uci_stub({
			firewall: {
				cfg0: { '.type': 'zone', '.name': 'cfg0', name: 'lan' },
				cfg1: { '.type': 'zone', '.name': 'cfg1', name: 'wan' }
			}
		}),
		run: (argv) => {
			if (argv[3] == 'status')
				return '{"Status":"online","uptime":42,"Active sessions":1,"Total sessions":3,"Total authentication failures":0,"IPs in ban list":0,"RX":"1 KB","TX":"2 KB"}';
			if (argv[3] == 'users')
				return '[{"ID":7,"Username":"alice","Groupname":"*","vpn-ipv4":"192.168.100.10","Remote IP":"198.51.100.2","Device":"vpns0","_Connected at":"1m","Cipher":"TLS1.3","Status":"connected","_RX":"1 KB","_TX":"2 KB"}]';
			return '';
		}
	});
	eq(res.installed, true);
	eq(res.enabled, true);
	eq(res.running, true);
	eq(res.pid, 1234);
	eq(res.has_ipv6, true);
	eq(res.zones, [ 'lan', 'wan' ]);
	eq(res.occtl.state, 'online');
	eq(res.occtl.active_sessions, 1);
	eq(length(res.users), 1);
	eq(res.users[0].id, 7);
	eq(res.users[0].username, 'alice');
	ok(index(res.ca_pem, 'BEGIN CERTIFICATE') >= 0);
	cleanup(root);
});

test('template read/write validates content and refuses symlinks', () => {
	let root = mkroot();
	let t = template({ root });
	eq(t.content, 'tcp-port = |PORT|\n');
	eq(t.truncated, false);

	let w = write_template({ root }, 'tcp-port = |PORT|\r\nmax-clients = |MAX_CLIENTS|');
	eq(w.ok, true);
	eq(readfile(`${root}/etc/ocserv/ocserv.conf.template`), 'tcp-port = |PORT|\nmax-clients = |MAX_CLIENTS|\n');

	eq(write_template({ root }, ''), STATUS.INVALID_ARGUMENT);
	eq(write_template({ root }, 'bad\0byte'), STATUS.INVALID_ARGUMENT);

	unlink(`${root}/etc/ocserv/ocserv.conf.template`);
	symlink('/etc/passwd', `${root}/etc/ocserv/ocserv.conf.template`);
	eq(template({ root }), STATUS.NOT_FOUND);
	eq(write_template({ root }, 'tcp-port = |PORT|\n'), STATUS.PERMISSION_DENIED);
	cleanup(root);
});

test('service, disconnect, and hash_password enforce strict argument validation', () => {
	eq(service(null, 'bogus'), STATUS.INVALID_ARGUMENT);
	eq(disconnect(null, 0), STATUS.INVALID_ARGUMENT);
	eq(disconnect(null, -5), STATUS.INVALID_ARGUMENT);

	let called = null;
	let d = disconnect({
		run: (argv) => {
			called = argv;
			return 'User 42 was disconnected';
		}
	}, 42);
	eq(d.ok, true);
	eq(called, [ '/usr/bin/occtl', 'disconnect', 'id', '42' ]);

	eq(hash_password(null, 'bad user', 'secret'), STATUS.INVALID_ARGUMENT);
	eq(hash_password(null, 'alice', 'bad\npass'), STATUS.INVALID_ARGUMENT);
	eq(hash_password({ hash_password: (u) => ({ hash: `$6$salt$${u}` }) }, 'alice', 'secret'), { hash: '$6$salt$alice' });

	eq(parse_occtl_users('[\n]'), []);
});

done();
