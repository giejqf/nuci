// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, symlink, unlink, writefile } from 'fs';
import { status, generate_key, service, normalize_key_name } from 'nuci.app.sshtunnel';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-sshtunnel-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/root`, 0o700);
mkdir(`${root}/root/.ssh`, 0o700);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
writefile(`${root}/etc/init.d/sshtunnel`, '#!/bin/sh\n');
writefile(`${root}/etc/rc.d/S99sshtunnel`, '');
writefile(`${root}/usr/bin/ssh`, '');
writefile(`${root}/usr/bin/ssh-keygen`, '');
writefile(`${root}/usr/bin/dropbearkey`, '');
writefile(`${root}/root/.ssh/id_test`, '-----BEGIN OPENSSH PRIVATE KEY-----\nPRIVATE-SECRET-DO-NOT-EXPOSE\n');
writefile(`${root}/root/.ssh/id_test.pub`, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITEST root@openwrt\n');
writefile(`${root}/root/.ssh/known_hosts`, 'example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHOST\n# comment\n');

let ran = [];
let mockCtx = {
	root,
	jobs: `${root}/jobs`,
	ubus: {
		call: (obj, method, args) => {
			if (obj == 'service' && method == 'list' && args.name == 'sshtunnel')
				return { sshtunnel: { instances: { prod: { running: true, pid: 5511 } } } };
			return null;
		}
	},
	spawn: (cmd) => {
		if (cmd[0] == '/usr/bin/ssh-keygen') {
			let f = root + cmd[7];
			writefile(f, 'GENERATED-PRIV\n');
			writefile(`${f}.pub`, 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINEWKEY root@openwrt\n');
			return 0;
		}
		return 1;
	},
	run: (cmd) => {
		push(ran, cmd);
		if (cmd[0] == '/usr/bin/dropbearkey' && cmd[1] == '-t')
			writefile(root + cmd[4], 'DROPBEAR-PRIV\n');
		return cmd[0] == '/usr/bin/dropbearkey' ? 'Public key portion is:\nssh-ed25519 AAAADROPBEAR root@openwrt\nFingerprint: x\n' : '';
	}
};

let st = status(mockCtx);
assert(st.installed === true && st.enabled === true && st.running === true, 'status running');
assert(length(st.instances) == 1 && st.instances[0].name == 'prod' && st.instances[0].pid == 5511, 'instance parsed');
assert(length(st.keys) == 1 && st.keys[0].name == 'id_test' && st.keys[0].format == 'openssh', 'public key listed');
assert(st.client == 'openssh' && st.can_generate === true, 'OpenSSH client recognized');
assert(index(st.keys[0].public_key, 'ssh-ed25519') == 0 && index(sprintf('%J', st), 'PRIVATE-SECRET') < 0, 'only public key exposed');
assert(length(st.known_hosts) == 1 && st.known_hosts[0].host == 'example.com', 'known_hosts parsed');

assert(normalize_key_name('lab') == 'id_lab', 'auto-prefixes id_');
assert(normalize_key_name('id_lab') == 'id_lab', 'keeps id_ prefix');
assert(normalize_key_name('../evil') == null, 'rejects traversal');
assert(normalize_key_name('bad name') == null, 'rejects space');
assert(normalize_key_name('id_a\n-f') == null, 'rejects a second line');

assert(generate_key(mockCtx, '../evil') === STATUS.INVALID_ARGUMENT, 'rejects invalid key name');
let dup = generate_key(mockCtx, 'id_test');
assert(dup.ok === false && dup.error == 'exists', 'refuses to overwrite existing key');
let created = generate_key(mockCtx, 'fresh');
assert(created.ok === true && created.name == 'id_fresh' && index(created.public_key, 'AAAAC3Nza') > 0, 'generates new key');

// Dropbear's client cannot read OpenSSH keys, so its own tool writes them.
unlink(`${root}/usr/bin/ssh`);
assert(status(mockCtx).client == null && generate_key(mockCtx, 'none').error == 'no_tool', 'missing client reported');
symlink('../sbin/dropbear', `${root}/usr/bin/ssh`);
st = status(mockCtx);
assert(st.client == 'dropbear' && st.can_generate === true, 'Dropbear client recognized');
created = generate_key(mockCtx, 'db');
assert(created.ok === true && created.public_key == 'ssh-ed25519 AAAADROPBEAR root@openwrt', 'dropbearkey used for Dropbear');
let db = filter(status(mockCtx).keys, (k) => k.name == 'id_db')[0];
assert(db.format == 'dropbear' && db.public_key == 'ssh-ed25519 AAAADROPBEAR root@openwrt', 'Dropbear key listed');

assert(service(mockCtx, 'start\nx') === STATUS.INVALID_ARGUMENT, 'rejects an action with a second line');
assert(service(mockCtx, 'bogus') === STATUS.INVALID_ARGUMENT, 'rejects invalid service action');

print('ok - sshtunnel ucode tests\n');
