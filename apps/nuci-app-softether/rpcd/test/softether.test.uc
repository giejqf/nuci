// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, writefile, mkdir } from 'fs';
import { status, account, nic_create, nic_delete, service } from 'nuci.app.softether';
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
	exec: (cmd, done) => {
		push(calls, cmd);
		assert(join(' ', slice(cmd, 0, 4)) == '/usr/bin/vpncmd localhost /client /csv', 'fixed program');
		if (cmd[4] == '/in:/usr/share/nuci/softether-status.txt')
			return done('The commands written in the file "x" will be used instead of input from keyboard.\nConnected to VPN Client "localhost".\n\nVPN Client>niclist\nVirtual Network Adapter Name,Status,MAC Address,Version\nlab0,Enabled,5EB7A79BC828,"Version 5.02, Build 5187"\nVPN Client>accountlist\nVPN Connection Setting Name,Status,VPN Server Hostname,Virtual Hub,Virtual Network Adapter Name\n"work ""a"", vpn",Connected,vpn.example.org:443 (Direct TCP/IP Connection),CORP,lab0\nbackup-vpn,Offline,127.0.0.1:443 (Direct TCP/IP Connection),DEFAULT,lab0');
		if (cmd[4] == '/cmd:accountstatusget' && cmd[5] == 'backup vpn')
			return done('Connected to VPN Client "localhost".\n\nItem,Value\nVPN Connection Setting Name,backup vpn\nSession Status,Retrying\n');
		if (cmd[5] == 'vpn1')
			return done('Connected to VPN Client "localhost".\n');
		if (cmd[5] == 'vpn0')
			return done('Connected to VPN Client "localhost".\n\nError occurred. (Error code: 30)\nA Virtual Network Adapter with the specified name already exists.\n');
		return done(null);
	}
};
const same = (out) => out;

let st = status(mockCtx, same);
assert(st.installed === true, 'installed should be true');
assert(st.enabled === true, 'enabled should be true');
assert(st.running === true && st.pid === 4242, 'running pid 4242');
assert(st.answered === true && length(calls) == 1, 'one vpncmd run for both lists');
assert(length(st.nics) == 1 && st.nics[0].name == 'lab0' && st.nics[0].version == 'Version 5.02, Build 5187', 'quoted CSV nic parsed');
assert(length(st.accounts) == 2 && st.accounts[0].name == 'work "a", vpn', 'two accounts parsed');
assert(status({ ...mockCtx, exec: (cmd, done) => done(null) }, same).answered === false, 'a silent client is reported');

let a = account(mockCtx, 'backup vpn', same);
assert(a.code === 0 && length(a.details) == 2 && a.details[1].value == 'Retrying', 'account details');
for (let bad in [ '', 'a" /cmd:nicdelete "b', '/cmd:nicdelete', 'a\nb', 'a\\b', null ])
	assert(account(mockCtx, bad, same) === STATUS.INVALID_ARGUMENT, `rejects account ${bad}`);

for (let bad in [ 'bad/name', 'bad name', '', 'vpn1\nx', '-é', 'twelve-chars' ])
	assert(nic_create(mockCtx, bad, same) === STATUS.INVALID_ARGUMENT, `rejects adapter ${bad}`);
assert(nic_delete(mockCtx, 'vpn1\nx', same) === STATUS.INVALID_ARGUMENT, 'rejects a second line');
assert(nic_create(mockCtx, 'vpn1', same).code === 0, 'creates valid nic');
assert(nic_create(mockCtx, 'vpn0', same).code === 30, 'reports the error code');
assert(nic_delete(mockCtx, 'vpn1', same).code === 0, 'deletes valid nic');
assert(nic_delete(mockCtx, 'gone', same).code === 1, 'reports a failed run');

function rep(c, n) {
	let s = '';
	for (let i = 0; i < n; i++)
		s += c;
	return s;
}
for (let c in [ [ nic_create, 11 ], [ nic_delete, 31 ], [ account, 255 ] ]) {
	assert(c[0](mockCtx, rep('a', c[1]), same) !== STATUS.INVALID_ARGUMENT, `accepts ${c[1]} characters`);
	assert(c[0](mockCtx, rep('a', c[1] + 1), same) === STATUS.INVALID_ARGUMENT, `refuses ${c[1] + 1} characters`);
}

assert(service(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');
assert(service(mockCtx, 'reload') === STATUS.INVALID_ARGUMENT, 'rejects unsupported reload');

print('ok - softether ucode tests\n');
