// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdir, mkdtemp, symlink, writefile } from 'fs';
import { test, eq, done } from 'harness';
import { ubus_stub } from 'stubs';
import { STATUS } from 'nuci.rpc';
import { RUNNER } from 'nuci.job';
import { status, login_url, apply_prefs, action, service, valid_route } from 'nuci.app.tailscale_community';

const CLI = '/usr/libexec/nuci/tailscale-cli';
const NODE = {
	Version: '1.106.4-2 (OpenWrt)',
	TUN: true,
	BackendState: 'Running',
	AuthURL: '',
	Self: { TailscaleIPs: [ '100.64.0.1', 'fd7a:115c:a1e0::1' ] },
	CurrentTailnet: { Name: 'example.ts.net' },
	Health: [ 'Synthetic warning' ],
	Peer: {
		'nodekey:a': {
			ID: 'nOffline', DNSName: 'attic.example.ts.net.', TailscaleIPs: [ '100.64.0.9' ],
			OS: 'linux', Online: false, LastSeen: '2026-12-01T10:00:00Z', TxBytes: 1, RxBytes: 2
		},
		'nodekey:b': {
			ID: 'nExit', DNSName: 'exit.example.ts.net.', TailscaleIPs: [ '100.64.0.2', 'fd7a:115c:a1e0::2' ],
			OS: 'linux', Online: true, CurAddr: '198.51.100.5:41641', Relay: 'fra', ExitNodeOption: true
		}
	}
};
const PREFS = {
	RouteAll: true, RunSSH: true, CorpDNS: true, NoSNAT: false, ExitNodeID: 'nExit', ExitNodeIP: '',
	AdvertiseRoutes: [ '192.168.1.0/24', '0.0.0.0/0', '::/0' ]
};

function with_root(fn) {
	let root = mkdtemp('/tmp/nuci-tailscale-XXXXXX');
	for (let d in [ '/etc', '/etc/init.d', '/etc/rc.d', '/usr', '/usr/sbin' ])
		mkdir(root + d, 0o755);
	writefile(root + '/etc/init.d/tailscale', '#!/bin/sh\n');
	writefile(root + '/usr/sbin/tailscale', 'bin');
	symlink('../init.d/tailscale', root + '/etc/rc.d/S80tailscale');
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

function router(root, node, prefs) {
	let calls = [], spawned = [];
	return {
		root, calls, spawned,
		ubus: ubus_stub({
			'service.list': { tailscale: { instances: { instance1: { running: true, pid: 9911 } } } }
		}),
		run: (argv) => {
			push(calls, argv);
			return argv[2] == 'status' ? sprintf('%J', node) : argv[3] == 'prefs' ? sprintf('%J', prefs) : null;
		},
		spawn: (argv) => {
			push(spawned, argv);
			return 0;
		}
	};
}

test('status: node, devices online first, and an exit node in the form the CLI takes', () => {
	with_root((root) => {
		let ctx = router(root, NODE, PREFS);
		let st = status(ctx);
		eq([ st.installed, st.enabled, st.running, st.pid ], [ true, true, true, 9911 ]);
		eq([ st.backend_state, st.version, st.tailnet ], [ 'Running', '1.106.4', 'example.ts.net' ]);
		eq(st.ips, [ '100.64.0.1', 'fd7a:115c:a1e0::1' ]);
		eq(map(st.peers, (p) => p.hostname), [ 'exit', 'attic' ]);
		eq(st.peer_count, 2);
		eq(st.peers[0].address, '198.51.100.5:41641');
		eq(st.prefs.exit_node, '100.64.0.2');
		eq(st.prefs.advertise_exit_node, true);
		eq(st.prefs.advertise_routes, [ '192.168.1.0/24' ]);
		eq([ st.prefs.ssh, st.prefs.accept_routes, st.prefs.snat_subnet_routes ], [ true, true, true ]);
		eq(ctx.calls[0], [ CLI, '3', 'status', '--json' ]);
		eq(status(router(root, NODE, { ...PREFS, AutoExitNode: 'any' })).prefs.exit_node, 'auto:any');
	});
});

test('status: a silent daemon leaves the preferences unknown', () => {
	with_root((root) => {
		let ctx = router(root, NODE, PREFS);
		ctx.run = () => '';
		let st = status(ctx);
		eq([ st.running, st.backend_state, st.prefs, st.peers ], [ true, '', null, [] ]);
	});
});

test('sign-in address: only through its own method', () => {
	with_root((root) => {
		let node = { ...NODE, BackendState: 'NeedsLogin', AuthURL: 'https://login.example/a/1234' };
		let ctx = router(root, node, PREFS);
		let st = status(ctx);
		eq(st.login_pending, true);
		eq(index(sprintf('%J', st), 'login.example'), -1);
		eq(login_url(ctx), { url: 'https://login.example/a/1234' });
		eq(login_url(router(root, { ...node, AuthURL: 'javascript:alert(1)' }, PREFS)), { url: '' });
	});
});

test('routes: subnets without host bits', () => {
	for (let r in [ '192.168.1.0/24', '10.0.0.0/8', '100.64.0.1/32', '172.16.128.0/17', '2001:db8::/32', '2001:db8::1/128' ])
		eq([ r, valid_route(r) ], [ r, true ]);
	for (let r in [
		'10.1.0.5/24', '172.16.64.0/17', '2001:db8::1/64', '0.0.0.0/0', '::/0', '10.0.0.0/33', '10.0.0.0',
		'300.0.0.0/8', '10.0.0.0/8\n--ssh', '10.0.0.0/8,11.0.0.0/8', null, 7
	])
		eq([ r, valid_route(r) ], [ r, false ]);
});

test('preferences: only the given ones are set', () => {
	with_root((root) => {
		let ctx = router(root, NODE, PREFS);
		apply_prefs(ctx, { ssh: false });
		eq(ctx.spawned[0], [ RUNNER, 'tailscale-cli', CLI, '10', 'set', '--ssh=false' ]);
		apply_prefs(ctx, { exit_node: '', advertise_routes: [], accept_dns: true });
		eq(ctx.spawned[1], [
			RUNNER, 'tailscale-cli', CLI, '10', 'set', '--accept-dns=true', '--advertise-routes=', '--exit-node='
		]);
		apply_prefs(ctx, { exit_node: 'auto:any', advertise_routes: [ '10.0.0.0/8', '2001:db8::/32' ] });
		eq(slice(ctx.spawned[2], 5), [ '--advertise-routes=10.0.0.0/8,2001:db8::/32', '--exit-node=auto:any' ]);
		for (let bad in [
			{}, { exit_node: 'nExit' }, { exit_node: '100.64.0.2\nx' }, { exit_node: '--ssh' },
			{ advertise_routes: [ '10.0.0.1/8' ] }, { advertise_routes: [ '10.0.0.0/8', 'x' ] }
		])
			eq(apply_prefs(ctx, bad), STATUS.INVALID_ARGUMENT);
		eq(length(ctx.spawned), 3);
	});
});

test('actions: fixed lists', () => {
	with_root((root) => {
		let ctx = router(root, NODE, PREFS);
		action(ctx, 'up');
		eq(ctx.spawned[0], [ RUNNER, 'tailscale-cli', CLI, '15', 'up' ]);
		service(ctx, 'restart');
		eq(ctx.spawned[1], [ RUNNER, 'tailscale', '/etc/init.d/tailscale', 'restart' ]);
		for (let bad in [ 'login', 'up\n', '', null ])
			eq(action(ctx, bad), STATUS.INVALID_ARGUMENT);
		for (let bad in [ 'reload', 'start\n', '', null ])
			eq(service(ctx, bad), STATUS.INVALID_ARGUMENT);
	});
});

done();
