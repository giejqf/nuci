// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, readfile, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { RUNNER } from 'nuci.job';
import { status, collect, poll, clear, service } from 'nuci.app.wifihistory';

const DIR = '/var/lib/nuci-wifihistory';
const LAPTOP = 'AA:BB:CC:DD:EE:01', PHONE = 'AA:BB:CC:DD:EE:02', GUEST = 'AA:BB:CC:DD:EE:03';

function entry(mac, ifname, last_seen) {
	return {
		mac, hostname: 'old-name', ipv4: '192.168.1.9', network: 'Home', ifname, connected: true,
		signal: -60, noise: -90, first_seen: 1000, last_seen
	};
}

function with_root(history, fn) {
	let root = mkdtemp('/tmp/nuci-wifihistory-XXXXXX');
	for (let d in [ '/etc', '/etc/init.d', '/etc/rc.d', '/usr', '/usr/libexec', '/usr/libexec/nuci', '/tmp', '/var', '/var/lib' ])
		mkdir(root + d, 0o755);
	writefile(root + '/etc/init.d/nuci-wifihistory', '');
	writefile(root + '/usr/libexec/nuci/wifihistory-poll', '');
	symlink('../init.d/nuci-wifihistory', root + '/etc/rc.d/S99nuci-wifihistory');
	writefile(root + '/tmp/dhcp.leases', `1 ${lc(LAPTOP)} 192.168.1.50 laptop *\n2 ${lc(PHONE)} 192.168.1.51 * *\n`);
	if (history) {
		mkdir(root + DIR, 0o755);
		writefile(root + DIR + '/history.json', sprintf('%J', history));
	}
	let err = null;
	try {
		fn(root);
	} catch (e) {
		err = e;
	}
	system([ 'rm', '-rf', root ]);
	if (err)
		die(err);
}

function radios(...interfaces) {
	return { radio0: { up: true, interfaces } };
}

const AP = { ifname: 'phy0-ap0', config: { mode: 'ap' } };

test('collect: names, addresses and times of stations; others go offline', () => {
	with_root({ [LAPTOP]: entry(LAPTOP, 'phy0-ap0', 1500), [PHONE]: entry(PHONE, 'phy0-ap0', 1500) }, (root) => {
		let ubus = ubus_stub({
			'network.wireless.status': radios(AP, { ifname: 'phy0-sta0', config: { mode: 'sta' } }),
			'iwinfo.info': { ssid: 'Home' },
			'iwinfo.assoclist': { results: [ { mac: lc(LAPTOP), signal: -51, noise: -92 } ] }
		});
		eq(collect({ root, ubus }, 2000), true);
		let found = status({ root, ubus }).history;
		eq(found[0], {
			mac: LAPTOP, hostname: 'laptop', ipv4: '192.168.1.50', network: 'Home', ifname: 'phy0-ap0',
			connected: true, signal: -51, noise: -92, first_seen: 1000, last_seen: 2000
		});
		eq([ found[1].mac, found[1].connected, found[1].hostname, found[1].last_seen ], [ PHONE, false, 'old-name', 1500 ]);
	});
});

test('collect: no answer is no reason to mark a station offline', () => {
	with_root({ [LAPTOP]: entry(LAPTOP, 'phy0-ap0', 1500), [GUEST]: entry(GUEST, 'phy1-ap0', 1400) }, (root) => {
		eq(collect({ root, ubus: ubus_stub({}) }, 2000), false);
		eq(map(status({ root }).history, (e) => e.connected), [ true, true ]);
		// phy0-ap0 is up but silent; phy1-ap0 is gone.
		eq(collect({ root, ubus: ubus_stub({ 'network.wireless.status': radios(AP) }) }, 2000), true);
		eq(map(status({ root }).history, (e) => e.connected), [ true, false ]);
	});
});

test('collect: keeps the newest 500 stations and survives a damaged file', () => {
	let many = {};
	for (let i = 0; i < 700; i++) {
		let mac = sprintf('AA:BB:CC:DD:%02X:%02X', i / 256, i % 256);
		many[mac] = entry(mac, 'phy0-ap0', 1000 + i);
	}
	with_root(many, (root) => {
		let ubus = ubus_stub({ 'network.wireless.status': {} });
		eq(collect({ root, ubus }, 5000), true);
		let history = status({ root }).history;
		eq([ length(history), history[0].last_seen, history[499].last_seen ], [ 500, 1699, 1200 ]);
		writefile(root + DIR + '/history.json', '{"broken');
		eq(status({ root }).history, []);
		eq(collect({ root, ubus }, 5001), true);
	});
});

test('clear: empties the history, also against a round under way', () => {
	with_root({ [LAPTOP]: entry(LAPTOP, 'phy0-ap0', 1500) }, (root) => {
		let ubus = {
			call: (object, method) => {
				if (method == 'status')
					return radios(AP);
				clear({ root });
				return { results: [] };
			}
		};
		eq(collect({ root, ubus }, 2000), true);
		eq(trim(readfile(root + DIR + '/history.json')), '{ }');
	});
	with_root(null, (root) => {
		eq(clear({ root }), { ok: true });
		eq(status({ root }).history, []);
	});
	with_root({}, (root) => {
		system([ 'ln', '-sf', '/etc/passwd', root + DIR + '/history.json' ]);
		eq(clear({ root }), STATUS.PERMISSION_DENIED);
		eq(status({ root }).history, []);
	});
});

test('service and check: detached jobs with fixed arguments', () => {
	with_root({}, (root) => {
		let spawned = [];
		let ctx = {
			root,
			spawn: (argv) => {
				push(spawned, argv);
				return 0;
			},
			ubus: ubus_stub({
				'service.list': { 'nuci-wifihistory': { instances: { instance1: { running: true, pid: 5 } } } }
			})
		};
		let st = status(ctx);
		eq([ st.installed, st.enabled, st.running ], [ true, true, true ]);
		poll(ctx);
		service(ctx, 'restart');
		eq(spawned, [
			[ RUNNER, 'wifihistory-poll', '/usr/bin/ucode', '/usr/libexec/nuci/wifihistory-poll' ],
			[ RUNNER, 'wifihistory', '/etc/init.d/nuci-wifihistory', 'restart' ]
		]);
		for (let bad in [ 'reload', 'start\n', '', null ])
			eq(service(ctx, bad), STATUS.INVALID_ARGUMENT);
	});
});

done();
