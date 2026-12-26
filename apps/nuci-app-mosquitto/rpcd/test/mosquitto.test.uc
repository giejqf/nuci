// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, writefile, symlink, lstat, chmod, unlink } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import {
	HOME,
	GENERATED,
	UCI_PATH,
	issues,
	secure,
	status,
	service,
	address_ok,
	topic_ok
} from 'nuci.app.mosquitto';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-mosquitto-' + name + '-XXXXXX');
	mkdir(dir + '/etc', 448);
	mkdir(dir + '/etc/config', 448);
	mkdir(dir + '/etc/rc.d', 448);
	mkdir(dir + '/etc/mosquitto', 448);
	mkdir(dir + '/tmp', 448);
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

function make_ctx(root, cfg, ubus_replies, spawned) {
	let replies = ubus_replies ?? {};
	return {
		root,
		uci: uci_stub(cfg ? { mosquitto: cfg } : {}),
		ubus: {
			call: (object, method, args) => {
				let v = replies[`${object}.${method}`];
				return type(v) == 'function' ? v(args) : v;
			}
		},
		spawn: (argv) => {
			if (spawned)
				push(spawned, argv);
			return 0;
		}
	};
}

test('status: reports procd state, config mode, local addresses and never leaks secrets', () => {
	with_root('status', (root) => {
		writefile(root + '/etc/mosquitto/mosquitto.conf', '# stock\n');
		mkdir(root + HOME, 448);
		writefile(root + HOME + '/native-boot', '1\n');
		symlink('../init.d/nuci-mosquitto', root + '/etc/rc.d/S80nuci-mosquitto');
		let cfg = {
			owrt: { '.type': 'owrt', '.name': 'owrt', use_uci: '1' },
			mosquitto: { '.type': 'mosquitto', '.name': 'mosquitto', allow_anonymous: '1' },
			b1: {
				'.type': 'bridge',
				'.name': 'b1',
				connection: 'edge',
				address: '127.0.0.1:1884',
				topic: [ 'sensors/# out 1' ],
				remote_password: 'super-secret-password',
				identity: 'edge-id',
				psk: '0123456789abcdef'
			}
		};
		let replies = {
			'service.list': (args) => {
				if (args?.name == 'nuci-mosquitto')
					return {
						'nuci-mosquitto': {
							instances: {
								instance1: {
									running: true,
									pid: 4242,
									command: [ 'mosquitto', '-c', GENERATED ]
								}
							}
						}
					};
				return {};
			},
			'network.interface.dump': {
				interface: [
					{
						'ipv4-address': [ { address: '192.168.1.1' }, { address: '127.0.0.1' } ],
						'ipv6-address': [ { address: 'fd00::1' } ]
					}
				]
			}
		};
		let st = status(make_ctx(root, cfg, replies));
		eq(st.running, true);
		eq(st.pid, 4242);
		eq(st.boot, true);
		eq(st.managed, true);
		eq(st.config_mode, 'uci');
		eq(st.config_file, GENERATED);
		eq(st.stock_conf_exists, true);
		eq(st.issues, []);
		eq(st.addresses, [ '192.168.1.1', '127.0.0.1', 'fd00::1' ]);
		let dumped = sprintf('%J', st);
		eq(index(dumped, 'super-secret-password'), -1);
		eq(index(dumped, '0123456789abcdef'), -1);
	});
});

test('issues: validates general, persistence, listeners and bridges', () => {
	with_root('valid', (root) => {
		let ok_cfg = {
			owrt: { '.type': 'owrt', '.name': 'owrt', use_uci: '1' },
			mosquitto: {
				'.type': 'mosquitto',
				'.name': 'mosquitto',
				log_dest: [ 'syslog', 'stderr' ],
				no_remote_access: '1',
				allow_anonymous: '0',
				sys_interval: '10',
				max_inflight_messages: '20',
				max_queued_messages: '100',
				max_queued_bytes: '0'
			},
			persistence: {
				'.type': 'persistence',
				'.name': 'persistence',
				persistence: '1',
				client_expiration: '3d',
				autosave_on_changes: '0',
				autosave_interval: '1800',
				file: 'mosquitto.db',
				location: '/tmp/mosquitto/'
			},
			l1: {
				'.type': 'listener',
				'.name': 'l1',
				bind_address: '127.0.0.1',
				port: '1884',
				protocol: 'websockets',
				http_dir: '/www/mqtt',
				tls_version: 'tlsv1.3',
				cafile: '/etc/ssl/ca.pem',
				certfile: '/etc/ssl/server.pem',
				keyfile: '/etc/ssl/server.key',
				ciphers: 'HIGH:!aNULL',
				psk_hint: 'router-mqtt'
			},
			b1: {
				'.type': 'bridge',
				'.name': 'b1',
				connection: 'uplink-1',
				address: '[fd00::2]:8883',
				topic: [ 'home/# out 1', 'cmd/# in 0 local/ remote/' ],
				start_type: 'automatic',
				keepalive_interval: '60',
				identity: 'router-edge',
				psk: 'deadbeef',
				tls_version: 'tlsv1.2'
			}
		};
		eq(issues(make_ctx(root, ok_cfg)), []);

		let bad_cfg = {
			owrt: { '.type': 'owrt', '.name': 'owrt', use_uci: '1' },
			mosquitto: {
				'.type': 'mosquitto',
				'.name': 'mosquitto',
				log_dest: [ 'syslog', 'invalid' ],
				sys_interval: '-5'
			},
			persistence: {
				'.type': 'persistence',
				'.name': 'persistence',
				persistence: '1',
				client_expiration: '5x',
				file: '../escape.db',
				location: '/tmp/no-slash'
			},
			l1: {
				'.type': 'listener',
				'.name': 'l1',
				port: '70000',
				protocol: 'http',
				cafile: '/etc/../shadow'
			},
			b1: {
				'.type': 'bridge',
				'.name': 'b1',
				connection: 'dup',
				address: 'bad host:1883',
				topic: [],
				psk: 'abc',
				remote_password: 'line1\nline2'
			},
			b2: {
				'.type': 'bridge',
				'.name': 'b2',
				connection: 'dup',
				address: '127.0.0.1:1883',
				topic: [ 'sensors/# sideways 1' ]
			}
		};
		let found = issues(make_ctx(root, bad_cfg));
		let fields = map(found, (i) => i.id + ':' + i.field + ':' + i.code);
		eq(index(fields, 'mosquitto:log_dest:value') >= 0, true);
		eq(index(fields, 'mosquitto:sys_interval:value') >= 0, true);
		eq(index(fields, 'persistence:client_expiration:value') >= 0, true);
		eq(index(fields, 'persistence:file:value') >= 0, true);
		eq(index(fields, 'persistence:location:value') >= 0, true);
		eq(index(fields, 'l1:port:value') >= 0, true);
		eq(index(fields, 'l1:protocol:value') >= 0, true);
		eq(index(fields, 'l1:cafile:value') >= 0, true);
		eq(index(fields, 'b1:address:value') >= 0, true);
		eq(index(fields, 'b1:topic:required') >= 0, true);
		eq(index(fields, 'b1:psk:value') >= 0, true);
		eq(index(fields, 'b1:remote_password:value') >= 0, true);
		eq(index(fields, 'b2:connection:duplicate') >= 0, true);
		eq(index(fields, 'b2:topic:value') >= 0, true);
	});
});

test('helpers: address_ok and topic_ok handle IPv4, IPv6, hostnames and topic directives', () => {
	eq(address_ok('broker.example.org'), true);
	eq(address_ok('broker.example.org:8883'), true);
	eq(address_ok('127.0.0.1:1883'), true);
	eq(address_ok('[::1]:1883'), true);
	eq(address_ok('::1'), true);
	eq(address_ok('127.0.0.1:0'), false);
	eq(address_ok('127.0.0.1:99999'), false);
	eq(address_ok('broker;id'), false);
	eq(topic_ok('power/# out 2'), true);
	eq(topic_ok('a/b both 1 loc/ rem/'), true);
	eq(topic_ok('a/b in 3'), false);
	eq(topic_ok('a/b\ninjected'), false);
});

test('secure: tightens UCI and generated file permissions and rejects symlinks', () => {
	with_root('secure', (root) => {
		writefile(root + UCI_PATH, 'config owrt owrt\n');
		chmod(root + UCI_PATH, 420);
		writefile(root + GENERATED, '# generated\n');
		chmod(root + GENERATED, 420);
		eq(secure({ root }), true);
		eq(lstat(root + UCI_PATH).mode & 511, 384);
		eq(lstat(root + GENERATED).mode & 511, 384);
		eq(lstat(root + HOME).mode & 511, 448);

		unlink(root + GENERATED);
		symlink('/etc/shadow', root + GENERATED);
		eq(secure({ root }), false);
	});
});

test('service: enforces action allowlist and blocks start on invalid UCI, not on a running stock service', () => {
	with_root('service', (root) => {
		let spawned = [];
		let ok_cfg = { owrt: { '.type': 'owrt', '.name': 'owrt', use_uci: '0' } };
		let c = make_ctx(root, ok_cfg, {}, spawned);
		for (let a in [ 'start', 'stop', 'restart', 'enable', 'disable' ])
			service(c, a);
		eq(
			spawned,
			map([ 'start', 'stop', 'restart', 'enable', 'disable' ], (a) => [
				RUNNER,
				'mosquitto',
				'/usr/libexec/nuci/mosquitto-controller',
				'service',
				a
			])
		);
		for (let bad in [ null, 1, 'reload', 'start; id', '__proto__' ])
			eq(service(c, bad), 2);
		eq(length(spawned), 5);

		let bad_cfg = {
			owrt: { '.type': 'owrt', '.name': 'owrt', use_uci: '1' },
			l1: { '.type': 'listener', '.name': 'l1', port: 'bad' }
		};
		eq(service(make_ctx(root, bad_cfg, {}, spawned), 'start'), 2);
		eq(service(make_ctx(root, bad_cfg, {}, spawned), 'restart'), 2);
		// Stopping remains allowed even when UCI has validation issues.
		let before = length(spawned);
		service(make_ctx(root, bad_cfg, {}, spawned), 'stop');
		eq(length(spawned), before + 1);

		// The controller stops a running stock service first.
		before = length(spawned);
		let native_running = {
			'service.list': (args) =>
				args?.name == 'mosquitto'
					? { mosquitto: { instances: { instance1: { running: true, pid: 99, command: [ 'mosquitto' ] } } } }
					: {}
		};
		service(make_ctx(root, ok_cfg, native_running, spawned), 'start');
		eq(length(spawned), before + 1);
	});
});

// The values end up in a line-based file: nothing may follow after a line break.
test('issues: refuses line breaks in every text option', () => {
	with_root('lines', (root) => {
		let nl = (v) => v + '\nuser root';
		let cfg = {
			owrt: { '.type': 'owrt', '.name': 'owrt', use_uci: '1' },
			m: { '.type': 'mosquitto', '.name': 'm', port: nl('1883'), sys_interval: nl('10'),
				password_file: nl('/etc/mosquitto/passwd'), acl_file: nl('/etc/mosquitto/acl') },
			p: { '.type': 'persistence', '.name': 'p', client_expiration: nl('3d'), file: nl('a.db'), location: nl('/tmp/') + '/' },
			l: { '.type': 'listener', '.name': 'l', port: '1884', bind_address: nl('lan'), ciphers: nl('HIGH'), psk_hint: nl('x'), certfile: nl('/a') },
			b: { '.type': 'bridge', '.name': 'b', connection: nl('edge'), address: nl('broker'), topic: [ nl('#') ],
				remote_password: nl('x'), identity: nl('id'), psk: nl('0123') }
		};
		let found = map(issues(make_ctx(root, cfg)), (i) => i.id + '.' + i.field);
		eq(sort(found), sort([
			'm.port', 'm.sys_interval', 'm.password_file', 'm.acl_file',
			'p.client_expiration', 'p.file', 'p.location',
			'l.bind_address', 'l.ciphers', 'l.psk_hint', 'l.certfile',
			'b.connection', 'b.address', 'b.topic', 'b.remote_password', 'b.identity', 'b.psk'
		]));
	});
});

done();
