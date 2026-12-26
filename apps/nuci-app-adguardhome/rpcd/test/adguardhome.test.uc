// SPDX-License-Identifier: Apache-2.0
'use strict';
import { readfile } from 'fs';
import { test, eq, here, done } from 'harness';
import { ubus_stub, uci_stub } from 'stubs';
import { status, service } from 'nuci.app.adguardhome';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-adguardhome/rpcd/test/fixtures';

function ctx(reply, ran, tree, file) {
	return {
		root: `${fixtures}/${tree ?? 'empty'}`,
		ubus: ubus_stub({ 'service.list': reply }),
		uci: uci_stub({ adguardhome: { config: { '.type': 'adguardhome', config_file: file } } }),
		spawn: a => { push(ran ?? [], a); return 0; },
	};
}

test('status follows procd, including stopped and absent instances', () => {
	eq(status(ctx(json(readfile(fixtures + '/service-list.json')))).running, true);
	eq(status(ctx({})).running, false);
	eq(status(ctx({ adguardhome: { instances: { one: { running: false } } } })).running, false);
});

test('a missing service is reported, and an unconfigured one offers its setup port', () => {
	let s = status(ctx({}));
	eq([ s.installed, s.enabled, s.configured, s.web_port ], [ false, false, false, 3000 ]);
	s = status(ctx({}, null, 'configured'));
	eq([ s.installed, s.enabled, s.configured, s.web_port ], [ true, true, true, 8053 ]);
});

test('only the port of a reachable web interface leaves the YAML file', () => {
	let dir = '/etc/adguardhome/';
	eq(status(ctx({}, null, 'configured', dir + 'local.yaml')).web_port, null);
	eq(status(ctx({}, null, 'configured', dir + 'v6.yaml')).web_port, 8054);
	eq(index(sprintf('%J', status(ctx({}, null, 'configured'))), 'synthetic'), -1);
});

test('service is a static allowlist of init actions', () => {
	let ran = [];
	let c = ctx({}, ran);
	for (let a in [ 'start', 'stop', 'restart', 'enable', 'disable' ])
		service(c, a);
	eq(ran, map([ 'start', 'stop', 'restart', 'enable', 'disable' ],
		a => [ RUNNER, 'adguardhome', '/etc/init.d/adguardhome', a ]));
	for (let a in [ null, {}, 1, 'restart; reboot', 'constructor', 'reload', 'start\n' ])
		eq(service(c, a), 2);
	eq(length(ran), 5);
});

done();
