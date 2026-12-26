// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, rmdir, symlink, unlink, writefile } from 'fs';
import { test, eq, ok, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { RUNNER } from 'nuci.job';
import {
	status,
	template,
	write_template,
	service,
	disconnect,
	hash_password,
	parse_occtl_users
} from 'nuci.app.ocserv';

const TUNNEL_DIRS = [ '/sys', '/sys/class', '/sys/class/net', '/sys/class/net/vpns0', '/sys/class/net/vpns0/statistics' ];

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
	for (let d in TUNNEL_DIRS)
		mkdir(`${root}${d}`, 0o755);
	writefile(`${root}/sys/class/net/vpns0/statistics/rx_bytes`, '1024\n');
	writefile(`${root}/sys/class/net/vpns0/statistics/tx_bytes`, '2048\n');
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
		`${root}/proc/net/ipv6_route`,
		`${root}/sys/class/net/vpns0/statistics/rx_bytes`,
		`${root}/sys/class/net/vpns0/statistics/tx_bytes`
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
		`${root}/proc`
	])
		rmdir(d);
	for (let d in reverse([ ...TUNNEL_DIRS ]))
		rmdir(`${root}${d}`);
	rmdir(root);
}

test('status projects procd, occtl status/users and public CA cert', () => {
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
		run: (argv) => {
			if (argv[3] == 'status')
				return '{"Status":"online","uptime":42,"Active sessions":1,"Total sessions":3,"Total authentication failures":0,"IPs in ban list":0,"RX":"1 KB","TX":"2 KB"}';
			if (argv[3] == 'users')
				// occtl 1.4.1 on 25.12.7, shortened
				return '[{"ID":7,"Username":"alice","Groupname":"staff","State":"connected","Device":"vpns0","Remote IP":"198.51.100.2","IPv4":"192.168.100.10","P-t-P IPv4":"192.168.100.1","_Last connected at":"    3s","raw_connected_at":1798173147,"TLS ciphersuite":"(TLS1.3)-(ECDHE-SECP256R1)-(RSA-PSS-RSAE-SHA256)-(AES-256-GCM)"}]';
			return '';
		}
	});
	eq(res.installed, true);
	eq(res.enabled, true);
	eq(res.running, true);
	eq(res.pid, 1234);
	eq(res.has_ipv6, true);
	eq(res.occtl.state, 'online');
	eq(res.occtl.active_sessions, 1);
	eq(res.users, [ {
		id: 7,
		username: 'alice',
		group: 'staff',
		vpn_ipv4: '192.168.100.10',
		vpn_ipv6: '',
		remote_ip: '198.51.100.2',
		device: 'vpns0',
		connected_at: 1798173147,
		cipher: '(TLS1.3)-(ECDHE-SECP256R1)-(RSA-PSS-RSAE-SHA256)-(AES-256-GCM)',
		status: 'connected',
		rx_bytes: 1024,
		tx_bytes: 2048
	} ]);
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
	eq(service(null, 'reload\nreboot'), STATUS.INVALID_ARGUMENT);

	// A reload also has to reach the running server.
	let spawned = [];
	service({ root: '/nonexistent', ubus: ubus_stub({}), spawn: (argv) => { push(spawned, argv); return 0; } }, 'reload');
	eq(spawned, [ [ RUNNER, 'ocserv', '/bin/sh', '-c', '/etc/init.d/ocserv reload && /usr/bin/occtl reload' ] ]);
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
	eq(hash_password(null, 'alice\nbob', 'secret'), STATUS.INVALID_ARGUMENT);
	// ocpasswd would take it for an option
	eq(hash_password(null, '-d', 'secret'), STATUS.INVALID_ARGUMENT);
	eq(hash_password(null, 'alice', 'bad\npass'), STATUS.INVALID_ARGUMENT);
	eq(hash_password({ hash_password: (u) => ({ hash: `$6$salt$${u}` }) }, 'alice', 'secret'), { hash: '$6$salt$alice' });
	eq(hash_password({ hash_password: (u) => ({ hash: `$6$salt$${u}` }) }, 'alice@example.org', 'secret'), { hash: '$6$salt$alice@example.org' });

	eq(parse_occtl_users({ root: '' }, '[\n]'), []);
});

done();
