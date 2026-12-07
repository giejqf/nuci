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

let st = status({
	root,
	jobs: `${root}/jobs`,
	ubus: fakeBus,
	run: (argv) => argv[1] == '-v' ? '4.10.5\n' : ''
});
assert(st.installed === true && st.running === true && st.version == '4.10.5', 'status running');
assert(st.has_generator === true && st.cert.exists === false, 'cert absent');

let gen = generate_cert({
	root,
	spawn: (argv) => {
		let kidx = index(argv, '-keyout');
		let cidx = index(argv, '-out');
		writefile(argv[kidx + 1], '-----BEGIN PRIVATE KEY-----\nFAKEKEY\n-----END PRIVATE KEY-----\n');
		writefile(argv[cidx + 1], '-----BEGIN CERTIFICATE-----\nFAKECERT\n-----END CERTIFICATE-----\n');
		return 0;
	}
}, 'router.lan', '127.0.0.1,router.lan', '/etc/weechat/tls/relay.pem');
assert(gen.ok === true && gen.cert.has_cert === true && gen.cert.has_key === true, 'cert generated');
assert(index(readfile(`${root}/etc/weechat/tls/relay.pem`), 'BEGIN CERTIFICATE') >= 0, 'pem written');

let cs = cert_status({ root }, '/etc/weechat/tls/relay.pem');
assert(cs.exists === true && cs.has_cert === true && cs.has_key === true, 'cert_status');
assert(cert_status({ root }, '/etc/passwd').managed === false, 'reject unmanaged path');
assert(generate_cert({ root }, 'bad cn!', '', '/etc/weechat/tls/relay.pem') === STATUS.INVALID_ARGUMENT, 'reject bad cn');
assert(generate_cert({ root }, 'ok', '', '/etc/passwd') === STATUS.INVALID_ARGUMENT, 'reject bad path');

symlink('/etc/passwd', `${root}/etc/weechat/tls/sym.pem`);
assert(generate_cert({ root }, 'ok', '', '/etc/weechat/tls/sym.pem') === STATUS.PERMISSION_DENIED, 'refuse symlink target');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'reject invalid action');

print('ok - weechat ucode tests\n');
