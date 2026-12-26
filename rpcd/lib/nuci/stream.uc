// SPDX-License-Identifier: Apache-2.0
//
// Limits of one /nuci/events stream (ADR-0001): how long it may last and
// whether uhttpd has a handler slot to spare for it.

'use strict';

import { context, list, read } from 'nuci.util';
import { parse_proc_stat } from 'nuci.status';

// uhttpd runs at most `max_requests` handlers at a time and queues the rest.
// Streams leave this many slots to short requests: an apply is confirmed
// through /nuci/probe (ADR-0002), and a transfer may run at the same time.
const RESERVED = 2;

/** Stream lifetime in seconds: below uhttpd's script_timeout, capped by nuci.main.sse_lifetime. */
function lifetime(uci) {
	let script_timeout = +(uci.get('uhttpd', 'main', 'script_timeout') ?? 60);
	let configured = +(uci.get('nuci', 'main', 'sse_lifetime') ?? 0);
	let limit = (script_timeout > 0) ? script_timeout - 5 : 3600;

	if (configured > 0 && configured < limit)
		limit = configured;

	return (limit < 5) ? 5 : limit;
}

/** Handlers uhttpd is running now, the caller included: the children of our parent process. */
function running_handlers(ctx) {
	ctx = context(ctx);

	let ppid = parse_proc_stat(read(ctx, '/proc/self/stat'))?.ppid;

	return length(filter(list(ctx, '/proc'), pid =>
		match(pid, /^[0-9]+$/s) && parse_proc_stat(read(ctx, `/proc/${pid}/stat`))?.ppid == ppid));
}

/** Handlers one client may have running (uhttpd.main; the defaults are uhttpd's own). */
function handler_slots(uci) {
	let total = +(uci.get('uhttpd', 'main', 'max_requests') ?? 3) || 3;
	let per_source = +(uci.get('uhttpd', 'main', 'max_requests_per_source') ?? int((total + 1) / 2));

	return (per_source > 0) ? min(total, per_source) : total;
}

/** Whether another stream leaves RESERVED handler slots free (one stream always may run). */
function slot_free(ctx, uci) {
	return running_handlers(ctx) <= max(1, handler_slots(uci) - RESERVED);
}

export { lifetime, running_handlers, handler_slots, slot_free };
