// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, writefile } from 'fs';
import { test, eq, ok, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { RUNNER } from 'nuci.job';
import { complaints, service, status } from 'nuci.app.strongswan_swanctl';

const root = mkdtemp('/tmp/nuci-strongswan-test-XXXXXX');
for (let dir in [ 'etc', 'etc/init.d', 'etc/rc.d', 'usr', 'usr/sbin', 'usr/lib', 'usr/lib/ipsec', 'usr/lib/ipsec/plugins' ])
	mkdir(`${root}/${dir}`, 0o755);
for (let file in [ 'etc/init.d/swanctl', 'etc/rc.d/S90swanctl', 'usr/sbin/swanmon',
                   'usr/lib/ipsec/plugins/libstrongswan-gcm.so', 'usr/lib/ipsec/plugins/libstrongswan-aes.so',
                   'usr/lib/ipsec/plugins/README' ])
	writefile(`${root}/${file}`, '');

const SAS = '{"errors":[],"data":[{"hq":{"state":"ESTABLISHED","remote-host":"203.0.113.10","remote-id":"hq.example.org","version":"2","established":"120","reauth-time":"3400","child-sas":{"lan-net-1":{"name":"lan-net","state":"INSTALLED","mode":"TUNNEL","protocol":"ESP","local-ts":["192.168.1.0/24"],"remote-ts":["10.0.0.0/24"],"encr-alg":"AES_GCM_16","encr-keysize":"256","bytes-in":"1024","bytes-out":"2048","life-time":"3600","install-time":"120","rekey-time":"3100","spi-in":"c0ffee01","spi-out":"deadbeef"}}}}]}';
const REPLIES = {
	version: '{"errors":[],"data":{"daemon":"charon","version":"6.0.7"}}',
	stats: '{"errors":[],"data":{"uptime":{"running":"4 minutes","since":"Dec 07 08:20:28 2026"},"ikesas":{"total":"1","half-open":"0"}}}',
	'list-sas': SAS
};

function context(extra) {
	return {
		root,
		jobs: `${root}/jobs`,
		uci: uci_stub({ network: {
			loopback: { '.type': 'interface', '.name': 'loopback' },
			wan: { '.type': 'interface', '.name': 'wan' }
		} }),
		ubus: ubus_stub({ 'service.list': { swanctl: { instances: { instance1: { running: true, pid: 8822 } } } } }),
		run: (cmd) => cmd[0] == '/usr/sbin/swanmon' ? REPLIES[cmd[1]] : null,
		...(extra ?? {})
	};
}

test('status: without the IKE daemon the app counts as not installed', () => {
	eq(status(context()).installed, false);
	writefile(`${root}/usr/lib/ipsec/charon`, '');
	eq(status(context()).installed, true);
});

test('status: reports the daemon, its connections, networks and crypto plugins', () => {
	let st = status(context());
	eq([ st.enabled, st.running, st.pid ], [ true, true, 8822 ]);
	eq(st.version, { daemon: 'charon', version: '6.0.7' });
	eq([ st.stats.ikesas_total, st.stats.uptime_running ], [ 1, '4 minutes' ]);
	eq(length(st.sas), 1);
	eq([ st.sas[0].name, st.sas[0].remote_id, st.sas[0].established ], [ 'hq', 'hq.example.org', 120 ]);
	let child = st.sas[0].children[0];
	eq([ child.name, child.bytes_out, child.spi_in ], [ 'lan-net', 2048, 'c0ffee01' ]);
	eq(st.networks, [ 'wan' ]);
	eq(st.plugins, [ 'aes', 'gcm' ]);
});

test('status: a broken swanmon answer is an error, not a crash', () => {
	let st = status(context({ run: () => 'no json' }));
	eq(length(st.swanmon_errors), 3);
	eq(st.sas, []);
});

test('messages of the init script are passed on, anything else in its output is not', () => {
	eq(complaints("ERROR: Can't have sha256 with aes256gcm128\nloaded ike secret 'ike-hq'\n  secret = abc\nWARNING: Closeaction trap can cause instability\n"),
	   [ "ERROR: Can't have sha256 with aes256gcm128", 'WARNING: Closeaction trap can cause instability' ]);
	eq(complaints(null), []);
	let many = '';
	for (let i = 0; i < 20; i++)
		many += `ERROR: ${i}\n`;
	eq(length(complaints(many)), 8);
});

test('service: only the listed actions reach the init script', () => {
	let spawned = [];
	let ctx = context({ spawn: (argv) => { push(spawned, argv); return 0; } });
	ok(type(service(ctx, 'reload')) == 'object');
	eq(spawned, [ [ RUNNER, 'strongswan-swanctl', '/etc/init.d/swanctl', 'reload' ] ]);
	for (let bad in [ 'invalid', 'start\nstop', 'stop\n', '', null ])
		eq(service(ctx, bad), STATUS.INVALID_ARGUMENT);
	eq(length(spawned), 1);
});

system([ 'rm', '-rf', root ]);
done();
