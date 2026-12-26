// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, readfile, symlink, writefile } from 'fs';
import { status, service, stats, read_file, write_file } from 'nuci.app.unbound';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-unbound-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/etc/unbound`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);
mkdir(`${root}/var`, 0o755);
mkdir(`${root}/var/lib`, 0o755);
mkdir(`${root}/var/lib/unbound`, 0o755);

writefile(`${root}/etc/init.d/unbound`, '#!/bin/sh\n');
writefile(`${root}/usr/sbin/unbound`, 'bin');
writefile(`${root}/usr/sbin/unbound-control`, 'bin');
writefile(`${root}/etc/rc.d/S19unbound`, '');
writefile(`${root}/etc/unbound/unbound_srv.conf`, '# server\n');
writefile(`${root}/var/lib/unbound/unbound.conf`, 'server:\n  port: 5354\n');

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'unbound')
			return { unbound: { instances: { unbound: { running: true, pid: 5354 } } } };
		if (obj == 'service' && method == 'list' && args?.name == 'dnsmasq')
			return { dnsmasq: { instances: { cfg01411c: { running: true } } } };
		return null;
	}
};

let dhcp = { foreach: (config, stype, fn) => config == 'dhcp' && stype == 'dnsmasq' && fn({ port: '1054' }) };
let st = status({ root, jobs: `${root}/jobs`, ubus: fakeBus, uci: dhcp });
assert(st.installed === true && st.has_control === true && st.enabled === true && st.running === true, 'status running');
assert(st.instances[0].pid === 5354, 'pid');
assert(st.dnsmasq_port === 1054, 'port of dnsmasq');
let plain = { foreach: (config, stype, fn) => fn({}) };
assert(status({ root, jobs: `${root}/jobs`, ubus: fakeBus, uci: plain }).dnsmasq_port === 53, 'default port of dnsmasq');
let off = { foreach: (config, stype, fn) => fn({ port: '0' }) };
assert(status({ root, jobs: `${root}/jobs`, ubus: fakeBus, uci: off }).dnsmasq_port === null, 'dnsmasq without DNS');

let r = read_file({ root }, 'srv');
assert(r.exists === true && r.content == '# server\n', 'srv content');
assert(read_file({ root }, 'bogus') === STATUS.INVALID_ARGUMENT, 'reject bogus file');
assert(read_file({ root }, 'srv\n') === STATUS.INVALID_ARGUMENT, 'reject a name with a line break');

let w = write_file({ root }, 'srv', '  do-not-query-localhost: no');
assert(w.saved === true, 'write saved');
assert(readfile(`${root}/etc/unbound/unbound_srv.conf`) == '  do-not-query-localhost: no\n', 'written normalized');
assert(write_file({ root }, 'generated', 'x') === STATUS.INVALID_ARGUMENT, 'reject write to generated');

symlink('/etc/passwd', `${root}/etc/unbound/unbound_ext.conf`);
assert(read_file({ root }, 'ext') === STATUS.PERMISSION_DENIED, 'refuse symlink read');
assert(write_file({ root }, 'ext', 'x') === STATUS.PERMISSION_DENIED, 'refuse symlink write');

let st2 = stats({
	root,
	ubus: fakeBus,
	run: (argv) => {
		if (argv[3] == 'stats_noreset') return 'total.num.queries=42\n';
		if (argv[3] == 'list_local_zones') return 'lan. static\n';
		if (argv[3] == 'list_local_data') return 'router.lan. 60 IN A 192.168.1.1\n';
		if (argv[0] == '/sbin/logread') return 'unbound: start of service\n';
		return '';
	}
});
assert(st2.stats == 'total.num.queries=42\n', 'stats output');
assert(st2.local_zones == 'lan. static\n', 'local zones');
assert(st2.log == 'unbound: start of service', 'log tail');
for (let bad in [ 'invalid', 'start\n', 'start; reboot', null, 1 ])
	assert(service({ root, jobs: `${root}/jobs` }, bad) === STATUS.INVALID_ARGUMENT, 'reject invalid action');

let long = '';
for (let i = 0; i < 4000; i++)
	long += 'blocked.example. always_nxdomain\n';
let st3 = stats({ root, ubus: fakeBus, run: () => long });
assert(length(st3.local_zones) < 33000 && length(st3.stats) < 33000, 'reports stay bounded');

print('ok - unbound ucode tests\n');
