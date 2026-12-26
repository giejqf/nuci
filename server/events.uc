// SPDX-License-Identifier: Apache-2.0
//
// NuCI Server-Sent Events handler for uhttpd-mod-ucode (D18, ADR-0001).
//
// GET /nuci/events?sid=<ubus_rpc_session>&streams=stats,syslog,...[&interval=2][&last=<id>]
//     [&syslog.after=<log id>][&kernlog.after=<seconds since boot>]
//
// uhttpd forks one process per request and SIGKILLs it after the global
// script_timeout, so every stream is bounded: it ends cleanly before the
// deadline and asks the EventSource to reconnect (see ADR-0001). It also
// runs a bounded number of handlers at once: a stream that would take one of
// the last slots is refused with 503, and that client polls instead.
//
// uhttpd compiles handlers in template mode, hence the {% %} wrapper.
{%

'use strict';

import { connect } from 'ubus';
import { cursor } from 'uci';
import { realtime, syslog, kernel_log, conntrack_summary } from 'nuci.status';
import { lifetime as stream_lifetime, slot_free } from 'nuci.stream';
import { wifi_stats } from 'nuci.wifi';

const SID_RE = /^[0-9a-f]{32}$/s;
const NULL_SID = '00000000000000000000000000000000';
// Seconds on a clock that NTP does not move: script_timeout is not wall time.
const now = () => clock(true)[0];
// Stream name -> collector(state) returning a payload, or null to skip this
// tick. `state` persists per stream for the life of the connection (cursors).
// Collectors are shared with the nuci.* plugins.
const COLLECTORS = {
	heartbeat: (st) => ({ t: time(), uptime: now() - st.start }),
	stats: () => realtime(),
	syslog: (st) => {
		let entries = syslog({ ubus: st.bus }, st.after);

		if (!length(entries))
			return null;

		st.after = entries[-1].id;
		return { entries };
	},
	kernlog: (st) => {
		let entries = kernel_log(null, st.after);

		if (!length(entries))
			return null;

		st.after = entries[-1].time;
		return { entries };
	},
	conntrack: () => conntrack_summary(),
	wifi: (st) => wifi_stats({ ubus: st.bus }),
};

// Initial cursor: the client's `<stream>.after`, else "now" (only new entries).
function initial_state(name, q, bus, start) {
	let st = { start, bus };

	if (name == 'syslog') {
		let after = q['syslog.after'];

		st.after = match(after ?? '', /^-?[0-9]+$/s) ? +after : (syslog({ ubus: bus }, null, 1)[-1]?.id ?? -1);
	}
	else if (name == 'kernlog') {
		let after = q['kernlog.after'];

		st.after = match(after ?? '', /^[0-9]+(\.[0-9]+)?$/s) ? +after : (kernel_log()[-1]?.time ?? -1);
	}

	return st;
}

function parse_query(qs) {
	let out = {};

	for (let pair in split(qs ?? '', '&')) {
		let kv = split(pair, '=', 2);

		if (length(kv[0]))
			out[uhttpd.urldecode(kv[0])] = uhttpd.urldecode(kv[1] ?? '');
	}

	return out;
}

function reply_error(code, msg) {
	uhttpd.send(`Status: ${code} ${msg}\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\n\r\n${msg}\n`);
}

function send_event(name, id, data) {
	uhttpd.send(`id: ${id}\nevent: ${name}\ndata: ${sprintf('%J', data)}\n\n`);
	uhttpd.flush();
}

global.handle_request = function(env) {
	if (env.REQUEST_METHOD != 'GET')
		return reply_error(405, 'Method Not Allowed');

	let q = parse_query(env.QUERY_STRING);
	let sid = q.sid;

	if (!match(sid, SID_RE) || sid == NULL_SID)
		return reply_error(403, 'Forbidden');

	let streams = uniq(filter(split(q.streams ?? 'heartbeat', ','), s => s in COLLECTORS));

	if (!length(streams))
		return reply_error(400, 'Bad Request');

	let bus = connect();

	if (!bus)
		return reply_error(503, 'Service Unavailable');

	for (let s in streams) {
		let res = bus.call('session', 'access', {
			ubus_rpc_session: sid, scope: 'nuci-events', object: s, function: 'read'
		});

		if (!res?.access)
			return reply_error(403, 'Forbidden');
	}

	let uci = cursor();

	if (!slot_free(null, uci))
		return reply_error(503, 'Service Unavailable');

	let interval = +(q.interval ?? 1);
	interval = (interval >= 1 && interval <= 60) ? interval : 1;

	let lifetime = stream_lifetime(uci);
	let start = now();
	// Event ids continue across reconnects (EventSource header, or `last` from our client).
	let id = +(env.headers?.['last-event-id'] ?? q.last ?? 0) || 0;

	uhttpd.send('Status: 200 OK\r\n' +
		'Content-Type: text/event-stream\r\n' +
		'Cache-Control: no-store\r\n' +
		'X-Accel-Buffering: no\r\n\r\n');
	uhttpd.send(`retry: 2000\n: nuci events, lifetime ${lifetime}s\n\n`);
	uhttpd.flush();

	let ticks = 0;
	let states = {};

	for (let s in streams)
		states[s] = initial_state(s, q, bus, start);

	let left;

	while ((left = lifetime - (now() - start)) > 0) {
		for (let s in streams) {
			let payload = COLLECTORS[s](states[s]);

			if (payload != null)
				send_event(s, ++id, payload);
		}

		// Keep idle connections (e.g. a quiet log) visibly alive.
		if (ticks % 10 == 9) {
			uhttpd.send(': keepalive\n\n');
			uhttpd.flush();
		}

		// Re-check the session every 10 ticks so a logout ends the stream.
		if (++ticks % 10 == 0 && !bus.call('session', 'access', {
			ubus_rpc_session: sid, scope: 'nuci-events', object: streams[0], function: 'read'
		})?.access)
			break;

		// Never sleep past the end: uhttpd would kill the stream without its `end`.
		sleep(min(interval, left) * 1000);
	}

	uhttpd.send('event: end\ndata: {"reconnect":true}\n\n');
	uhttpd.flush();
};

%}
