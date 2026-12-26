// SPDX-License-Identifier: Apache-2.0
'use strict';

import { mkdtemp, mkdir, writefile } from 'fs';
import { status, traffic, graph, remove_iface, reset_iface, service } from 'nuci.app.vnstat2';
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
		if (argv[1] == '--dbiflist') return 'br-lan\neth0\n--config\n';
		return '';
	}
});
assert(st.installed === true && st.has_vnstati === true && st.running === true, 'status running');
assert(length(st.db_interfaces) == 2 && st.db_interfaces[0] == 'br-lan', 'db_interfaces');
assert(st.volatile === true, 'the default database directory is a RAM disk');
mkdir(`${root}/mnt`, 0o755);
writefile(`${root}/etc/vnstat.conf`, `;DatabaseDir "/var/lib/vnstat"\nDatabaseDir "/mnt"\n`);
assert(status({ root, jobs: `${root}/jobs`, ubus: fakeBus, run: () => '' }).volatile === false, 'moved database');

let ran = null;
let day = traffic({
	root,
	run: (argv) => {
		ran = argv;
		// vnstat 2.13, shortened
		return '{"vnstatversion":"2.13","jsonversion":"2","interfaces":[{"name":"br-lan","alias":"","traffic":{"total":{"rx":1024,"tx":2048},"day":[{"id":5,"date":{"year":2026,"month":12,"day":23},"timestamp":1797984000,"rx":10,"tx":20}]}}]}';
	}
}, 'br-lan', 'day');
assert(join(' ', ran) == '/usr/bin/vnstat --json d 62 br-lan', 'one bounded list');
assert(day.total.tx === 2048 && length(day.entries) == 1 && day.entries[0].date.day === 23 && day.entries[0].rx === 10, 'entries');
assert(traffic({ root, run: () => null }, 'br-lan', 'day') === STATUS.NOT_FOUND, 'interface without data');
assert(traffic({ root }, 'br-lan', 'constructor') === STATUS.INVALID_ARGUMENT, 'reject unknown period');
assert(traffic({ root }, 'br-lan\neth0', 'day') === STATUS.INVALID_ARGUMENT, 'reject a second line');
assert(traffic({ root }, '--config', 'day') === STATUS.INVALID_ARGUMENT, 'reject an option');

let g = graph({
	root,
	run: (argv) => {
		ran = argv;
		return '\x89PNG\r\n\x1a\nfake';
	}
}, 'br-lan', 'd', true);
assert(g.available === true && length(g.png_base64) > 0, 'graph base64');
assert(index(join(' ', ran), '-d -i br-lan') > 0 && index(join(' ', ran), '--invert-colors 1') > 0, 'graph for a dark page');
assert(graph({ root }, '../bad', 's') === STATUS.INVALID_ARGUMENT, 'reject bad iface');
assert(graph({ root }, 'br-lan', 'z') === STATUS.INVALID_ARGUMENT, 'reject bad mode');
assert(remove_iface({ root }, '-x') === STATUS.INVALID_ARGUMENT, 'reject an option');
assert(remove_iface({ root }, 'bad/if') === STATUS.INVALID_ARGUMENT, 'reject remove bad iface');
assert(reset_iface({ root, spawn: () => 0 }, 'br-lan').ok === true, 'reset iface');
const LONG = 'abcdefghijklmnopabcdefghijklmnop';
assert(reset_iface({ root, spawn: () => 0 }, LONG)?.ok === true, 'accept 32 characters');
assert(reset_iface({ root, spawn: () => 0 }, LONG + 'q') === STATUS.INVALID_ARGUMENT, 'reject 33 characters');
assert(service({ root, jobs: `${root}/jobs` }, 'invalid') === STATUS.INVALID_ARGUMENT, 'reject invalid action');

print('ok - vnstat2 ucode tests\n');
