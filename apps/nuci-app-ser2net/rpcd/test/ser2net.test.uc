// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { status, service } from 'nuci.app.ser2net';
import { RUNNER } from 'nuci.job';

function with_root(name, fn) {
	let dir = mkdtemp('/tmp/nuci-ser2net-' + name + '-XXXXXX');
	mkdir(dir + '/dev', 0o755);
	mkdir(dir + '/etc', 0o755);
	mkdir(dir + '/etc/init.d', 0o755);
	mkdir(dir + '/etc/rc.d', 0o755);
	mkdir(dir + '/sys', 0o755);
	mkdir(dir + '/sys/class', 0o755);
	mkdir(dir + '/sys/class/leds', 0o755);
	mkdir(dir + '/sys/class/leds/rs485:green', 0o755);
	mkdir(dir + '/usr', 0o755);
	mkdir(dir + '/usr/sbin', 0o755);
	writefile(dir + '/sys/class/leds/rs485:green/trigger', '[none] timer transient\n');
	writefile(dir + '/dev/ttyUSB0', '');
	// A numbered port without hardware behind it, and one with.
	for (let name, kind in { ttyS0: '0', ttyS1: '4' }) {
		writefile(dir + '/dev/' + name, '');
		mkdir(dir + '/sys/class/tty', 0o755);
		mkdir(dir + '/sys/class/tty/' + name, 0o755);
		writefile(dir + `/sys/class/tty/${name}/type`, kind + '\n');
	}
	writefile(dir + '/etc/init.d/ser2net', '#!/bin/sh\n');
	writefile(dir + '/usr/sbin/ser2net', 'bin');
	symlink('../init.d/ser2net', dir + '/etc/rc.d/S99ser2net');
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

test('status: reports procd state, serial devices and sysfs LEDs', () => {
	with_root('status', (root) => {
		let ubus = ubus_stub({
			'service.list': {
				ser2net: { instances: { instance1: { running: true, pid: 5000 } } }
			}
		});
		let st = status({ root, ubus });
		eq(st.installed, true);
		eq(st.enabled, true);
		eq(st.running, true);
		eq(st.pid, 5000);
		eq(st.serial_devices, [ '/dev/ttyUSB0', '/dev/ttyS1' ]);
		eq(st.leds, [ 'rs485:green' ]);
		eq(st.led_trigger, true);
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
		eq(spawned[0], [ RUNNER, 'ser2net', '/etc/init.d/ser2net', 'start' ]);
		for (let bad in [ 'invalid', 'start\n', null ])
			eq(service(ctx, bad), STATUS.INVALID_ARGUMENT);
	});
});

done();
