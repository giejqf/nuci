// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, readfile, symlink, writefile } from 'fs';
import { status, cert_status, generate_cert, service } from 'nuci.app.weechat';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-weechat-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/etc/weechat`, 0o755);
mkdir(`${root}/etc/weechat/tls`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);

writefile(`${root}/etc/init.d/weechat`, '#!/bin/sh\n');
writefile(`${root}/usr/bin/weechat-headless`, '');
writefile(`${root}/usr/sbin/px5g`, '');
writefile(`${root}/etc/rc.d/S90weechat`, '');

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'weechat')
			return { weechat: { instances: { instance1: { running: true, pid: 9000 } } } };
		return null;
	}
};

let asked = 0;
let probe = () => status({
	root,
	jobs: `${root}/jobs`,
	ubus: fakeBus,
	run: (argv) => {
		asked++;
		return argv[1] == '-v' ? '4.10.6\n' : '';
	}
});
let st = probe();
assert(st.installed === true && st.running === true && st.version == '4.10.6', 'status running');
assert(probe().version == '4.10.6' && asked === 1, 'version is asked once per installed file');
assert(st.has_generator === true && st.cert.exists === false, 'cert absent');

let made = null;
let gen = generate_cert({
	root,
	spawn: (argv) => {
		made = argv;
		let kidx = index(argv, '-keyout');
		let cidx = index(argv, '-out');
		writefile(argv[kidx + 1], '-----BEGIN PRIVATE KEY-----\nFAKEKEY\n-----END PRIVATE KEY-----\n');
		writefile(argv[cidx + 1], '-----BEGIN CERTIFICATE-----\nFAKECERT\n-----END CERTIFICATE-----\n');
		return 0;
	}
}, 'router.lan', '127.0.0.1,router.lan', '/etc/weechat/tls/relay.pem');
assert(index(made, 'subjectAltName=IP:127.0.0.1') > 0 && index(made, 'subjectAltName=DNS:router.lan') > 0, 'px5g gets one option per name');
assert(index(made, 'extendedKeyUsage=serverAuth') > 0, 'server certificate');
assert(gen.ok === true && gen.cert.has_cert === true && gen.cert.has_key === true, 'cert generated');
assert(index(readfile(`${root}/etc/weechat/tls/relay.pem`), 'BEGIN CERTIFICATE') >= 0, 'pem written');

let cs = cert_status({ root }, '/etc/weechat/tls/relay.pem');
assert(cs.exists === true && cs.has_cert === true && cs.has_key === true, 'cert_status');
assert(cert_status({ root }, '/etc/passwd').managed === false, 'reject unmanaged path');
assert(cert_status({ root }, '/etc/weechat/tls/relay.pem\nx.pem').managed === false, 'reject a path with a second line');
assert(generate_cert({ root }, 'ok\nx', '', '/etc/weechat/tls/relay.pem') === STATUS.INVALID_ARGUMENT, 'reject a name with a second line');
assert(generate_cert({ root }, 'ok', 'router.lan\nx', '') === STATUS.INVALID_ARGUMENT, 'reject an alternative name with a second line');
assert(generate_cert({ root }, 'ok', '', '/etc/weechat/tls/a.pem\n/etc/passwd') === STATUS.INVALID_ARGUMENT, 'reject a target with a second line');
assert(generate_cert({ root, spawn: () => 1 }, 'ok', '', '') === STATUS.UNKNOWN_ERROR, 'a failed generator is an error');
assert(service({ root }, 'start\nstop') === STATUS.INVALID_ARGUMENT, 'reject an action with a second line');
assert(generate_cert({ root }, 'bad cn!', '', '/etc/weechat/tls/relay.pem') === STATUS.INVALID_ARGUMENT, 'reject bad cn');
assert(generate_cert({ root }, 'ok', '', '/etc/passwd') === STATUS.INVALID_ARGUMENT, 'reject bad path');

// A failed generator (UNKNOWN_ERROR) means that the names were accepted.
let long = (n) => substr('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 0, n);
let names = (cn, san) => generate_cert({ root, spawn: () => 1 }, cn, san, '');
assert(names('ok', `${long(63)}.lan`) === STATUS.UNKNOWN_ERROR, 'a label may have 63 characters');
for (let san in [ `${long(64)}.lan`, 'DNS:', 'a..b', '-a.lan', 'a-.lan', '.lan' ])
	assert(names('ok', san) === STATUS.INVALID_ARGUMENT, `reject the name ${san}`);
assert(names(long(128), 'ok') === STATUS.UNKNOWN_ERROR, 'a common name may have 128 characters');
assert(names(long(129), 'ok') === STATUS.INVALID_ARGUMENT, 'reject a longer common name');

symlink('/etc/passwd', `${root}/etc/weechat/tls/sym.pem`);
assert(generate_cert({ root }, 'ok', '', '/etc/weechat/tls/sym.pem') === STATUS.PERMISSION_DENIED, 'refuse symlink target');

let spawned = null;
service({ root, spawn: (argv) => { spawned = argv; return 0; } }, 'start');
assert(join(' ', slice(spawned, 1)) == 'weechat /etc/init.d/weechat start', 'a service action is one fixed command');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'reject invalid action');

print('ok - weechat ucode tests\n');
