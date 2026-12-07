// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, graph, remove_iface, reset_iface, service } from 'nuci.app.vnstat2';
import { STATUS } from 'nuci.rpc';

function assert(cond, msg) {
	if (!cond) {
		warn(`FAIL: ${msg}\n`);
		exit(1);
	}
}

let root = mkdtemp('/tmp/nuci-vnstat2-test-XXXXXX');
mkdir(`${root}/etc`, 0o755);
mkdir(`${root}/etc/init.d`, 0o755);
mkdir(`${root}/etc/rc.d`, 0o755);
mkdir(`${root}/usr`, 0o755);
mkdir(`${root}/usr/bin`, 0o755);
mkdir(`${root}/usr/sbin`, 0o755);
writefile(`${root}/etc/init.d/vnstat`, '#!/bin/sh\n');
writefile(`${root}/usr/bin/vnstat`, '');
writefile(`${root}/usr/bin/vnstati`, '');
writefile(`${root}/usr/sbin/vnstatd`, '');
writefile(`${root}/etc/rc.d/S60vnstat`, '');

let fakeBus = {
	call: (obj, method, args) => {
		if (obj == 'service' && method == 'list' && args?.name == 'vnstat')
			return { vnstat: { instances: { instance1: { running: true, pid: 777 } } } };
		return null;
	}
};

let st = status({
	root,
	jobs: `${root}/jobs`,
	ubus: fakeBus,
	run: (argv) => {
		if (argv[1] == '--dbiflist') return 'br-lan\neth0\n';
		if (argv[1] == '--json') return '{"interfaces":[{"name":"br-lan","traffic":{"total":{"rx":1024,"tx":2048}}}]}';
		return '';
	}
});
assert(st.installed === true && st.has_vnstati === true && st.running === true, 'status running');
assert(length(st.db_interfaces) == 2 && st.db_interfaces[0] == 'br-lan', 'db_interfaces');
assert(st.stats.interfaces[0].traffic.total.rx === 1024, 'stats parsed');

let g = graph({
	root,
	run: () => '\x89PNG\r\n\x1a\nfake'
}, 'br-lan', 's');
assert(g.available === true && length(g.png_base64) > 0, 'graph base64');
assert(graph({ root }, '../bad', 's') === STATUS.INVALID_ARGUMENT, 'reject bad iface');
assert(graph({ root }, 'br-lan', 'z') === STATUS.INVALID_ARGUMENT, 'reject bad mode');
assert(remove_iface({ root }, 'bad/if') === STATUS.INVALID_ARGUMENT, 'reject remove bad iface');
assert(reset_iface({ root, spawn: () => 0 }, 'br-lan').ok === true, 'reset iface');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'reject invalid action');

print('ok - vnstat2 ucode tests\n');
