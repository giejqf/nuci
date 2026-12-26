// SPDX-License-Identifier: Apache-2.0
'use strict';

import { readfile, writefile, mkdtemp, mkdir, lstat, symlink } from 'fs';
import { test, eq, ok, here, done } from 'harness';
import { ubus_stub } from 'stubs';
import {
	parse_log, digest, parse_clients, mask, unmask, valid_file, status_path,
	status, instance_log, service, files, file_read, file_write, file_delete, genkey, HIDDEN
} from 'nuci.app.openvpn';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-openvpn/rpcd/test/fixtures';
// Recorded on the 25.12.0 armsr lab (OpenVPN 2.7.7: a server and a client on
// the loopback address with their own tun devices, plus a client with an
// options error that procd keeps respawning).
const SERVICE = json(readfile(fixtures + '/service-list.json'));
const LOG = readfile(fixtures + '/logread.txt') + readfile(fixtures + '/logread-bad.txt');
const LOGREAD = '/sbin/logread -l 1500 -e openvpn[(]';

// uci double that also answers get(config, section) with the section type.
function uci_stub(data) {
	return {
		get: (config, section, option) => (option == null)
			? data[config]?.[section]?.['.type']
			: data[config]?.[section]?.[option],
		foreach: (config, type, fn) => {
			for (let name, s in data[config] ?? {})
				if (s['.type'] == type)
					fn({ ...s, '.name': name });
		},
	};
}

const UCI = {
	openvpn: {
		globals: { '.type': 'globals', autostart: '1' },
		srv: {
			'.type': 'openvpn', enabled: '1', port: '11941', dev: 'tun1', server: '10.99.0.0 255.255.255.0', dh: 'none',
			ca: '/etc/openvpn/ca.crt', cert: '/etc/openvpn/server.crt', key: '/etc/openvpn/server.key',
			status: '/var/run/openvpn.srv.status',
		},
		cli: { '.type': 'openvpn', enabled: '1', client: '1', dev: 'tun2', remote: [ '127.0.0.1 11941' ] },
		bad: { '.type': 'openvpn', enabled: '1', client: '1', ca: '/etc/openvpn/nope.crt', tls_auth: '/etc/openvpn/nope.key 1' },
		off: { '.type': 'openvpn', enabled: '0', config: '/etc/openvpn/office.conf' },
	},
};

function ctx(root, outputs, ran, spawned) {
	return {
		root: fixtures + '/' + root,
		ubus: ubus_stub({ 'service.list': (root == 'root') ? SERVICE : {} }),
		uci: uci_stub(UCI),
		run: (argv) => { push(ran ?? [], argv); return outputs?.[join(' ', argv)]; },
		spawn: (argv) => { push(spawned ?? [], argv); return 0; },
	};
}

test('parse_log: syslog line split into time, instance, pid and message', () => {
	let l = parse_log('Tue Oct 27 00:47:27 2026 daemon.notice openvpn(cli)[6095]: net_addr_v4_add: 10.99.0.2/24 dev tun2\n' +
		'Wed Oct  7 01:02:03 2026 daemon.err openvpn(a.b-c)[7]: Options error: x\nnoise\n');

	eq(l, [
		{ time: 'Tue Oct 27 00:47:27 2026', name: 'cli', pid: 6095, text: 'net_addr_v4_add: 10.99.0.2/24 dev tun2' },
		{ time: 'Wed Oct  7 01:02:03 2026', name: 'a.b-c', pid: 7, text: 'Options error: x' },
	]);
});

test('digest: up after initialisation, device and address, errors until the next success', () => {
	let e = (text) => ({ text });

	eq(digest([ e('TUN/TAP device tun2 opened'), e('net_addr_v4_add: 10.99.0.2/24 dev tun2'), e('Initialization Sequence Completed') ]),
		{ up: true, device: 'tun2', address: '10.99.0.2/24', error: null });
	// the kernel's data channel (2.7 with kmod-ovpn-backports)
	eq(digest([ e('DCO device tun2 opened'), e('ovpn-dco device [tun2] opened'), e('net_addr_v4_add: 10.99.0.2/24 dev tun2'),
		e('net_addr_v6_add: fd00:8::2/64 dev tun2'), e('Initialization Sequence Completed') ]),
		{ up: true, device: 'tun2', address: '10.99.0.2/24', error: null });
	eq(digest([ e('DCO device tun3 opened') ]).device, 'tun3');
	eq(digest([ e('Initialization Sequence Completed'), e('SIGUSR1[soft,ping-restart] received, process restarting') ]).up, false);
	eq(digest([ e('Options error: No client-side authentication method is specified.') ]).error,
		'Options error: No client-side authentication method is specified.');
	eq(digest([ e('TLS Error: TLS key negotiation failed'), e('Initialization Sequence Completed') ]).error, null);
	eq(digest([ e('Cannot load CA certificate file /etc/openvpn/x.crt (no entries were read)'), e('Exiting due to fatal error') ]).error,
		'Cannot load CA certificate file /etc/openvpn/x.crt (no entries were read)');
	eq(digest([ e('Exiting due to fatal error') ]).error, 'Exiting due to fatal error');
});

test('parse_clients: status version 1 table and version 2/3 rows', () => {
	eq(parse_clients(readfile(fixtures + '/root/var/run/openvpn.srv.status')), [
		{ name: 'client', address: '127.0.0.1:54585', virtual_address: '10.99.0.2', rx: 3753, tx: 3314, since: '2026-10-27 00:52:59' },
	]);
	eq(parse_clients('TITLE,OpenVPN 2.7.7\nHEADER,CLIENT_LIST,Common Name,Real Address\nCLIENT_LIST,bob,1.2.3.4:5,10.8.0.6,,100,200,Mon Oct 26 10:00:00 2026,1,UNDEF,0,0,AES-256-GCM\nEND\n'), [
		{ name: 'bob', address: '1.2.3.4:5', virtual_address: '10.8.0.6', rx: 100, tx: 200, since: 'Mon Oct 26 10:00:00 2026' },
	]);
	eq(parse_clients('Common Name,Real Address,Bytes Received,Bytes Sent,Connected Since\nann,tcp6-server:[2001:db8::7]:443,1,2,2026-12-25 05:22:39\nROUTING TABLE\n')[0].address, '[2001:db8::7]:443');
	eq(parse_clients('OpenVPN STATISTICS\nUpdated,2026-10-27 00:53:57\nEND\n'), []);
});

test('status_path: the instance file unless a uci path points somewhere else than run, tmp or log', () => {
	let c = ctx('root');

	eq(status_path(c, 'srv'), '/var/run/openvpn.srv.status');
	eq(status_path({ ...c, uci: uci_stub({ openvpn: { x: { status: '/etc/shadow 5' } } }) }, 'x'), '/var/run/openvpn.x.status');
	eq(status_path({ ...c, uci: uci_stub({ openvpn: { x: { status: '/tmp/vpn.status 5' } } }) }, 'x'), '/tmp/vpn.status');
	eq(status_path({ ...c, uci: uci_stub({ openvpn: { x: { status: '/tmp/../etc/shadow' } } }) }, 'x'), '/var/run/openvpn.x.status');
});

test('status: uci instances with procd state and log, path instances, missing files', () => {
	let ran = [];
	let s = status(ctx('root', { [LOGREAD]: LOG }, ran));
	let by = {};

	for (let i in s.instances)
		by[i.name] = i;

	eq([ s.enabled, s.running, s.autostart ], [ true, true, true ]);
	eq(map(s.instances, i => i.name), [ 'srv', 'cli', 'bad', 'off', 'office' ]);

	// the server: the recorded run (pid 8465) is up on tun1, one client from the status file
	eq([ by.srv.running, by.srv.pid, by.srv.state, by.srv.device, by.srv.address ], [ true, 8465, 'up', 'tun1', '10.99.0.1/24' ]);
	eq(length(by.srv.clients), 1);
	eq(by.srv.clients[0].name, 'client');
	eq(by.srv.missing, [ 'cert' ]);

	eq([ by.cli.state, by.cli.device, by.cli.address, by.cli.clients ], [ 'up', 'tun2', '10.99.0.2/24', [] ]);

	// procd lists the failing instance but it is not running: the log says why
	eq([ by.bad.running, by.bad.state ], [ false, 'stopped' ]);
	ok(index(by.bad.error, 'Options error') == 0, by.bad.error);
	eq(by.bad.missing, [ 'ca', 'tls_auth' ]);

	// disabled in uci, and a configuration file nobody mentions in uci
	eq([ by.off.enabled, by.off.state, by.off.uci ], [ false, 'stopped', true ]);
	eq([ by.office.uci, by.office.enabled, by.office.state ], [ false, true, 'stopped' ]);

	eq(ran, [ [ '/sbin/logread', '-l', '1500', '-e', 'openvpn[(]' ] ]);
});

test('status: a tunnel whose log lines have rolled out of the buffer', () => {
	let addr = (dev, a) => `23: ${dev}    inet6 fe80::1/64 scope link \\       valid_lft forever\n` +
		`23: ${dev}    ${a} scope global ${dev}\\       valid_lft forever preferred_lft forever\n`;
	let out = {
		'/sbin/ip -o addr show dev tun1': addr('tun1', 'inet 10.99.0.1/24 brd 10.99.0.255'),
		'/sbin/ip -o addr show dev tun2': addr('tun2', 'inet6 fd00:8::2/64'),
	};
	let get = (outputs, name) => {
		let i = filter(status(ctx('root', outputs)).instances, i => i.name == name)[0];
		return [ i.running, i.state, i.device, i.address ];
	};

	// srv: the device of its tun descriptor; cli: DCO, the device it is configured for
	eq(get(out, 'srv'), [ true, 'up', 'tun1', '10.99.0.1/24' ]);
	eq(get(out, 'cli'), [ true, 'up', 'tun2', 'fd00:8::2/64' ]);
	// a device without an address proves nothing
	eq(get({}, 'cli'), [ true, 'running', 'tun2', null ]);
	// the log knows better: this process is connecting again
	let pid = filter(status(ctx('root', {})).instances, i => i.name == 'cli')[0].pid;
	eq(get({ ...out, [LOGREAD]: `Tue Oct 27 00:47:27 2026 daemon.notice openvpn(cli)[${pid}]: SIGUSR1[soft,ping-restart] received, process restarting\n` }, 'cli'),
		[ true, 'starting', null, null ]);
	eq(get({ ...out, [LOGREAD]: `Tue Oct 27 00:47:27 2026 daemon.notice openvpn(cli)[${pid}]: OpenVPN 2.7.10 aarch64-openwrt-linux-gnu\n` }, 'cli')[1], 'starting');
});

test('status: a router without the service state or logs', () => {
	let s = status(ctx('empty', {}));

	eq([ s.enabled, s.running ], [ false, false ]);
	eq(map(s.instances, i => [ i.name, i.state ]), [ [ 'srv', 'stopped' ], [ 'cli', 'stopped' ], [ 'bad', 'stopped' ], [ 'off', 'stopped' ] ]);
});

test('log: the lines of one instance, name validated', () => {
	let l = instance_log(ctx('root', { [LOGREAD]: LOG }), 'bad');

	eq(length(l.lines), 12);
	eq(l.lines[1].text, 'Options error: No client-side authentication method is specified.  You must use either --cert/--key, --pkcs12, or --auth-user-pass');
	eq(instance_log(ctx('root'), 'a b'), 2);
	eq(instance_log(ctx('root'), '../x'), 2);
	eq(instance_log(ctx('root'), 'x;reboot'), 2);
});

test('service: fixed command lines, instance only when it exists', () => {
	let spawned = [];
	let c = ctx('root', {}, [], spawned);

	service(c, 'restart');
	service(c, 'start', 'srv');
	service(c, 'stop', 'office');
	eq(spawned, [
		[ RUNNER, 'openvpn', '/etc/init.d/openvpn', 'restart' ],
		[ RUNNER, 'openvpn', '/etc/init.d/openvpn', 'start', 'srv' ],
		[ RUNNER, 'openvpn', '/etc/init.d/openvpn', 'stop', 'office' ],
	]);

	// start at boot does not start or stop anything now
	service(c, 'enable');
	service(c, 'disable');
	eq(slice(spawned, 3), [
		[ RUNNER, 'openvpn', '/etc/init.d/openvpn', 'enable' ],
		[ RUNNER, 'openvpn', '/etc/init.d/openvpn', 'disable' ],
	]);

	eq(service(c, 'kill'), 2);
	eq(service(c, 'start', 'nosuch'), 2);
	eq(service(c, 'start', 'srv; reboot'), 2);
	eq(service(c, 'enable', 'srv'), 2);
	eq(length(spawned), 5);
});

test('valid_file: plain names with a known extension, nothing else', () => {
	for (let n in [ 'a.ovpn', 'office.conf', 'ca.crt', 'my-server_1.key', 'x.pem', 'crl.crl' ])
		ok(valid_file(n), n);

	for (let n in [ '', '../a.conf', 'a/b.conf', '/etc/passwd', '.a.conf', 'a.sh', 'a.conf.bak', 'a..conf', 'a b.conf', 'a.CONF', 'a.ovpn\n', null, 5 ])
		ok(!valid_file(n), `${n}`);
});

test('mask: keys, tls keys and passwords are hidden, certificates are not', () => {
	let text = readfile(fixtures + '/root/etc/openvpn/provider.ovpn');
	let m = mask(text);

	ok(index(m, 'SECRETSECRET') < 0);
	ok(index(m, 'AAAA') < 0);
	ok(index(m, 'PUBLIC') >= 0);
	ok(index(m, '<key>\n' + HIDDEN + '\n</key>') >= 0);
	ok(index(m, 'remote-cert-tls server') >= 0);
	eq(unmask(m, text), text);

	let open = 'client\n<key>\nSECRET\n';

	eq(mask(open), 'client\n<key>\n' + HIDDEN);
	eq(unmask('<key>\n' + HIDDEN, open), null);
	eq(mask('<auth-user-pass>\nuser\npass\n</auth-user-pass>\n'), '<auth-user-pass>\n' + HIDDEN + '\n</auth-user-pass>\n');
});

test('unmask: new secrets stay, markers without a source are refused', () => {
	let old = '<key>\nOLD\n</key>\n<tls-auth>\nT1\n</tls-auth>\n';
	let text = '<key>\nNEW\n</key>\n<tls-auth>\n' + HIDDEN + '\n</tls-auth>\n';

	eq(unmask(text, old), '<key>\nNEW\n</key>\n<tls-auth>\nT1\n</tls-auth>\n');
	eq(unmask('<secret>\n' + HIDDEN + '\n</secret>\n', old), null);
	eq(unmask(text, null), null);
	eq(unmask('verb 3\n', null), 'verb 3\n');
});

function tmproot() {
	let root = mkdtemp('/tmp/nuci-openvpn-XXXXXX');

	mkdir(root + '/etc');
	mkdir(root + '/etc/openvpn');

	return root;
}

test('files: configs and credentials listed, secrets flagged', () => {
	let f = files(ctx('root')).files;

	eq(map(f, x => [ x.name, x.kind ]), [
		[ 'ca.crt', 'credential' ], [ 'office.conf', 'config' ], [ 'provider.ovpn', 'config' ], [ 'server.key', 'credential' ],
	]);
	eq(map(filter(f, x => x.kind == 'config'), x => x.secrets), [ false, true ]);
	eq(files(ctx('empty')), { files: [] });
});

test('file_read: configurations with secrets hidden; credentials and odd names refused', () => {
	let r = file_read(ctx('root'), 'provider.ovpn');

	eq([ r.name, r.secrets ], [ 'provider.ovpn', true ]);
	ok(index(r.content, 'SECRETSECRET') < 0);
	ok(index(r.content, 'PUBLIC') >= 0);

	eq(file_read(ctx('root'), 'server.key'), 2);
	eq(file_read(ctx('root'), 'ca.crt'), 2);
	eq(file_read(ctx('root'), '../../etc/passwd'), 2);
	eq(file_read(ctx('root'), 'missing.conf'), 4);
});

test('file_write: a hidden secret survives an edit; new files and credentials are written as given', () => {
	let root = tmproot();
	let c = { root };
	let old = readfile(fixtures + '/root/etc/openvpn/provider.ovpn');

	writefile(root + '/etc/openvpn/provider.ovpn', old);

	let shown = file_read(c, 'provider.ovpn').content;
	let res = file_write(c, 'provider.ovpn', shown + 'verb 4\n');

	eq([ res.name, res.kind, res.secrets ], [ 'provider.ovpn', 'config', true ]);
	eq(readfile(root + '/etc/openvpn/provider.ovpn'), old + 'verb 4\n');
	eq(lstat(root + '/etc/openvpn/provider.ovpn').mode & 0777, 0600);

	// a marker for a block the file never had cannot be restored
	eq(file_write(c, 'other.ovpn', shown), 2);

	// CRLF is normalised, a missing final newline added
	file_write(c, 'new.conf', 'client\r\ndev tun');
	eq(readfile(root + '/etc/openvpn/new.conf'), 'client\ndev tun\n');

	// credentials: written, listed, never readable
	file_write(c, 'client.key', '-----BEGIN PRIVATE KEY-----\nxx\n-----END PRIVATE KEY-----\n');
	eq(readfile(root + '/etc/openvpn/client.key'), '-----BEGIN PRIVATE KEY-----\nxx\n-----END PRIVATE KEY-----\n');
	eq(lstat(root + '/etc/openvpn/client.key').mode & 0777, 0600);
	eq(file_read(c, 'client.key'), 2);
	eq(sort(map(files(c).files, x => x.name)), [ 'client.key', 'new.conf', 'provider.ovpn' ]);

	// bad input
	eq(file_write(c, '../x.conf', 'a'), 2);
	eq(file_write(c, 'x.sh', 'a'), 2);
	eq(file_write(c, 'x.conf', ''), 2);
	eq(file_write(c, 'x.conf', 'a\u0000b'), 2);
	let big = 'a';

	while (length(big) < 50000)
		big += big;

	eq(file_write(c, 'x.conf', big), 2);
	eq(file_write(c, 'x.conf', 5), 2);
	ok(lstat(root + '/etc/openvpn/x.conf') == null);
	ok(lstat(root + '/etc/openvpn/provider.ovpn.nuci-new') == null);
});

test('files are never followed through a symlink', () => {
	let root = tmproot();
	let c = { root };

	writefile(root + '/target', 'secret\n');
	symlink(root + '/target', root + '/etc/openvpn/evil.conf');

	eq(file_read(c, 'evil.conf'), 4);
	eq(file_write(c, 'evil.conf', 'client\n'), 2);
	eq(file_delete(c, 'evil.conf'), 4);
	eq(files(c), { files: [] });
	eq(readfile(root + '/target'), 'secret\n');
});

test('file_delete: only regular files that are there', () => {
	let root = tmproot();
	let c = { root };

	writefile(root + '/etc/openvpn/a.conf', 'client\n');
	eq(file_delete(c, 'a.conf'), { name: 'a.conf' });
	eq(file_delete(c, 'a.conf'), 4);
	eq(file_delete(c, '../a.conf'), 2);
});

test('names with a second line are refused everywhere', () => {
	let ran = [], spawned = [], c = ctx('root', {}, ran, spawned);
	for (let name in [ 'office.conf\n', 'office.conf\n/../../../etc/shadow', '../x\noffice.conf', '\noffice.conf' ]) {
		eq(valid_file(name), false, name);
		eq(file_read(c, name), 2, name);
		eq(file_write(c, name, 'client\n'), 2, name);
		eq(file_delete(c, name), 2, name);
	}
	eq(genkey(c, 'a.key\n--config', 'tls-crypt'), 2);
	for (let name in [ 'srv\n', 'srv\n; reboot', '../x\nsrv' ]) {
		eq(instance_log(c, name), 2, name);
		eq(service(c, 'start', name), 2, name);
	}
	eq(service(c, 'start\nreboot', ''), 2);
	eq(ran, []);
	eq(spawned, []);
});

test('genkey: new .key file only, mode 0600, openvpn run with fixed arguments', () => {
	let root = tmproot();
	let spawned = [];
	let c = {
		root,
		spawn: (argv) => { push(spawned, argv); writefile(argv[3], '# 2048 bit OpenVPN static key\n'); return 0; },
	};
	let r = genkey(c, 'ta.key', 'tls-crypt');

	eq([ r.name, r.kind, r.size ], [ 'ta.key', 'credential', 30 ]);
	eq(spawned, [ [ '/usr/sbin/openvpn', '--genkey', 'tls-crypt', root + '/etc/openvpn/ta.key.nuci-new' ] ]);
	eq(lstat(root + '/etc/openvpn/ta.key').mode & 0777, 0600);
	ok(lstat(root + '/etc/openvpn/ta.key.nuci-new') == null);

	eq(genkey(c, 'ta.key', 'tls-crypt'), 2); // exists
	eq(genkey(c, 'ta.crt', 'tls-crypt'), 2);
	eq(genkey(c, 'b.key', 'rm -rf'), 2);
	eq(genkey(c, '../b.key', 'secret'), 2);
	eq(length(spawned), 1);

	eq(genkey({ root, spawn: () => 1 }, 'c.key', 'secret'), 9);
	ok(lstat(root + '/etc/openvpn/c.key') == null);
});

done();
