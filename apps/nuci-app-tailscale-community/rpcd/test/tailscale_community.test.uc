// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, apply_prefs, action, service } from 'nuci.app.tailscale_community';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-tailscale-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);
writefile(`${root}/etc/init.d/tailscale`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S80tailscale`, '');
writefile(`${root}/usr/sbin/tailscale`, '');

let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'tailscale')
				return { tailscale: { instances: { instance1: { running: true, pid: 9911 } } } };
			return null;
		}
	},
	run: (cmd) => {
		if (cmd[1] == 'status')
			return '{"BackendState":"Running","Version":"1.104.6","TUN":true,"Self":{"TailscaleIPs":["100.64.0.1","fd7a:115c::1"]},"CurrentTailnet":{"Name":"example.ts.net"},"Health":[],"Peer":{"node1":{"ID":"n1","DNSName":"laptop.example.ts.net.","TailscaleIPs":["100.64.0.2"],"OS":"linux","Online":true,"CurAddr":"198.51.100.5:41641","ExitNode":false,"ExitNodeOption":true,"TxBytes":100,"RxBytes":200}}}';
		if (cmd[1] == 'debug' && cmd[2] == 'prefs')
			return '{"RouteAll":true,"AdvertiseRoutes":["192.168.1.0/24","0.0.0.0/0"],"ShieldsUp":false,"RunSSH":true,"RunWebClient":false,"NoSNAT":false,"CorpDNS":true}';
		return null;
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true && st.pid === 9911, 'status running');
assert(st.backend_state == 'Running' && st.version == '1.104.6' && st.ipv4 == '100.64.0.1', 'tailscale status parsed');
assert(length(st.peers) == 1 && st.peers[0].hostname == 'laptop' && st.peers[0].online === true, 'peers parsed');
assert(st.prefs.accept_routes === true && st.prefs.advertise_exit_node === true && st.prefs.advertise_routes[0] == '192.168.1.0/24', 'prefs parsed');

assert(apply_prefs(mockCtx, { advertise_routes: ['not-a-cidr'] }) === STATUS.INVALID_ARGUMENT, 'rejects invalid CIDR');
assert(apply_prefs(mockCtx, { exit_node: 'bad;node' }) === STATUS.INVALID_ARGUMENT, 'rejects bad exit_node');
assert(action(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid op');
assert(service(mockCtx, 'reload') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');

print('ok - tailscale-community ucode tests\n');
