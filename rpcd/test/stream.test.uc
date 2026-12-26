// SPDX-License-Identifier: Apache-2.0
'use strict';

import { test, eq, done } from 'harness';
import { uci_stub } from 'stubs';
import { mkdtemp, mkdir, writefile } from 'fs';
import { lifetime, running_handlers, handler_slots, slot_free } from 'nuci.stream';

const uci = (main, nuci) => uci_stub({ uhttpd: { main }, nuci: { main: nuci ?? {} } });

test('a stream ends before script_timeout, or earlier when configured', () => {
	eq(lifetime(uci({})), 55);
	eq(lifetime(uci({ script_timeout: '120' })), 115);
	eq(lifetime(uci({ script_timeout: '120' }, { sse_lifetime: '30' })), 30);
	eq(lifetime(uci({ script_timeout: '20' }, { sse_lifetime: '30' })), 15);
	eq(lifetime(uci({ script_timeout: '4' })), 5);
	eq(lifetime(uci({ script_timeout: '0' })), 3600);
});

test('slots for one client: the total, or the cap per address (default half)', () => {
	eq(handler_slots(uci({ max_requests: '6', max_requests_per_source: '0' })), 6);
	eq(handler_slots(uci({ max_requests: '6' })), 3);
	eq(handler_slots(uci({ max_requests: '6', max_requests_per_source: '10' })), 6);
	eq(handler_slots(uci({})), 2);
});

// uhttpd is process 500 with `n` handlers, one of them this one; 900 is somebody else's child.
function fixture(n) {
	let root = mkdtemp('/tmp/nuci-stream-XXXXXX');
	let proc = (pid, ppid) => {
		mkdir(`${root}/proc/${pid}`);
		writefile(`${root}/proc/${pid}/stat`, `${pid} (uhttpd) S ${ppid} 1 1 0 -1 0 0 0 0 0 1 1 0 0 20 0 1 0 100 1000 10 0\n`);
	};

	mkdir(root + '/proc');
	proc(500, 1);
	proc(900, 1);
	proc('self', 500);

	for (let i = 1; i <= n; i++)
		proc(500 + i, 500);

	return { root };
}

test('streams leave two slots to other requests', () => {
	let u = uci({ max_requests: '6', max_requests_per_source: '0' });

	eq(running_handlers(fixture(4)), 4);
	eq([ slot_free(fixture(4), u), slot_free(fixture(5), u) ], [ true, false ]);
	// Too few slots to leave any: one stream still runs.
	eq([ slot_free(fixture(1), uci({})), slot_free(fixture(2), uci({})) ], [ true, false ]);
});

done();
