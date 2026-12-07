// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, writefile, mkdir } from 'fs';
import { status, nic_create, nic_delete, service } from 'nuci.app.softether';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-softether-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/libexec`, 0o755);
mkdir(`${root}/usr/libexec/softethervpn`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
writefile(`${root}/etc/init.d/softethervpnclient`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S92softethervpnclient`, '');
writefile(`${root}/usr/libexec/softethervpn/vpnclient`, '');
writefile(`${root}/usr/bin/vpncmd`, '');

let calls = [];
let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'softethervpnclient')
				return { softethervpnclient: { instances: { instance1: { running: true, pid: 4242 } } } };
			return null;
		}
	},
	run: (cmd) => {
		push(calls, cmd);
		if (cmd[4] == '/cmd:niclist')
			return 'Connected to VPN Client "localhost".\n\nVirtual Network Adapter Name,Status,MAC Address,Version\nlab0,Enabled,5EB7A79BC828,"Version 5.02, Build 5187"\n';
		if (cmd[4] == '/cmd:accountlist')
			return 'Connected to VPN Client "localhost".\n\nVPN Connection Setting Name,Status,VPN Server Hostname,Virtual Hub,Virtual Network Adapter Name\nwork-vpn,Connected,vpn.example.org:443 (Direct TCP/IP Connection),CORP,lab0\nbackup-vpn,Offline,127.0.0.1:443 (Direct TCP/IP Connection),DEFAULT,lab0\n';
		if (cmd[4] == '/cmd:accountstatusget' && cmd[5] == 'work-vpn')
			return 'Connected to VPN Client "localhost".\n\nItem,Value\nVPN Connection Setting Name,work-vpn\nSession Status,Connection Completed (Session Established)\nCipher Name,TLS_AES_256_GCM_SHA384\n';
		if (cmd[4] == '/cmd:niccreate' && cmd[5] == 'vpn1')
			return 'Connected to VPN Client "localhost".\n';
		if (cmd[4] == '/cmd:nicdelete' && cmd[5] == 'vpn1')
			return 'Connected to VPN Client "localhost".\n';
		return 'Error occurred.\n';
	}
};

let st = status(mockCtx);
assert(st.installed === true, 'installed should be true');
assert(st.enabled === true, 'enabled should be true');
assert(st.running === true && st.pid === 4242, 'running pid 4242');
assert(length(st.nics) == 1 && st.nics[0].name == 'lab0' && st.nics[0].version == 'Version 5.02, Build 5187', 'quoted CSV nic parsed');
assert(length(st.accounts) == 2, 'two accounts parsed');
assert(st.accounts[0].name == 'work-vpn' && length(st.accounts[0].details) == 3, 'connected account details fetched');
assert(st.accounts[1].name == 'backup-vpn' && length(st.accounts[1].details) == 0, 'offline account skipped accountstatusget');

assert(nic_create(mockCtx, 'bad/name') === STATUS.INVALID_ARGUMENT, 'rejects slash in nic name');
assert(nic_create(mockCtx, 'bad name') === STATUS.INVALID_ARGUMENT, 'rejects space in nic name');
assert(nic_create(mockCtx, '') === STATUS.INVALID_ARGUMENT, 'rejects empty nic name');
let cr = nic_create(mockCtx, 'vpn1');
assert(cr.ok === true && cr.name == 'vpn1', 'creates valid nic');
let dl = nic_delete(mockCtx, 'vpn1');
assert(dl.ok === true && dl.name == 'vpn1', 'deletes valid nic');

assert(service(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');
assert(service(mockCtx, 'reload') === STATUS.INVALID_ARGUMENT, 'rejects unsupported reload');

print('ok - softether ucode tests\n');
