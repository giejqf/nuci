// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-banip: state of the banIP service (its runtime JSON), the feed and
// country catalogues, the local allow- and blocklists, the per-set report
// and banIP's own actions (reload, restart, start, stop, enable, disable,
// report, search, set content) as detached jobs.

'use strict';

import { writefile, rename, glob, stat } from 'fs';
import { context, read, read_int, lines } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/banip';
const RUNTIME = '/var/run/banIP/banIP.runtime.json';
const LOCK = '/var/run/banIP/banIP.lock';
const PIDFILE = '/var/run/banIP/banIP.pid';
const REPORT = '/tmp/banIP-report/ban_report.jsn';
const FEEDS = '/etc/banip/banip.feeds';
const CUSTOM_FEEDS = '/etc/banip/banip.custom.feeds';
const COUNTRIES = '/etc/banip/banip.countries';
const LISTS = {
	allow: '/etc/banip/banip.allowlist',
	block: '/etc/banip/banip.blocklist',
};
// Job names: "banip" (service actions), "banip-report", "banip-search" (search and set content).
const ACTIONS = {
	reload: [ 'banip', INIT, 'reload' ],
	restart: [ 'banip', INIT, 'restart' ],
	start: [ 'banip', INIT, 'start' ],
	stop: [ 'banip', INIT, 'stop' ],
	enable: [ 'banip', INIT, 'enable' ],
	disable: [ 'banip', INIT, 'disable' ],
	report: [ 'banip-report', INIT, 'report', 'gen' ],
};
// A whole list goes in one /ubus request (64 KiB): bounded well below that.
const MAX_LINES = 3000;
const MAX_LINE = 300;
const MAX_BYTES = 48 * 1024;
const MAX_LOG = 60;

const LABEL = '[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?';
const DOMAIN_RE = regexp(`^(${LABEL}\\.)+[a-z]+$`, 's');
const SET_RE = regexp('^[A-Za-z0-9_.]{1,64}$', 's');

function parse_json(text) {
	try {
		return text ? json(text) : null;
	}
	catch (e) {
		return null;
	}
}

function valid_ip4(s) {
	let p = split(s, '.');

	if (length(p) != 4)
		return false;

	for (let o in p)
		if (!match(o, /^(0|[1-9][0-9]{0,2})$/s) || +o > 255)
			return false;

	return true;
}

// Hex groups only (banIP's lists take no IPv4-mapped notation).
function valid_ip6(s) {
	if (type(s) != 'string' || !match(s, /^[0-9A-Fa-f:]+$/s))
		return false;

	let halves = split(s, '::');

	if (length(halves) > 2)
		return false;

	// "a::b::c" splits into three, ":::" into three, "::" into two empty halves
	if (index(s, ':::') >= 0)
		return false;

	let groups = (str) => (str == '') ? [] : split(str, ':');
	let all = [ ...groups(halves[0]), ...((length(halves) == 2) ? groups(halves[1]) : []) ];

	for (let g in all)
		if (!match(g, /^[0-9A-Fa-f]{1,4}$/s))
			return false;

	return (length(halves) == 2) ? length(all) < 8 : length(all) == 8;
}

// IPv4 or IPv6 address with an optional prefix length.
function valid_net(s) {
	if (type(s) != 'string')
		return false;

	let p = split(s, '/');

	if (length(p) > 2)
		return false;

	let v4 = valid_ip4(p[0]);

	if (!v4 && !valid_ip6(p[0]))
		return false;

	if (length(p) == 2) {
		if (!match(p[1], /^[0-9]{1,3}$/s))
			return false;

		if (+p[1] > (v4 ? 32 : 128))
			return false;
	}

	return true;
}

function valid_mac(s) {
	return type(s) == 'string' && match(s, /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}(\/([0-9]|[1-3][0-9]|4[0-8]))?$/s) != null;
}

function valid_domain(d) {
	return type(d) == 'string' && length(d) <= 253 && match(d, DOMAIN_RE) != null;
}

// One line of a local list: blank, a comment, or an address / network /
// MAC (with an optional IP) / domain, optionally followed by a comment.
function valid_line(l) {
	if (type(l) != 'string' || length(l) > MAX_LINE || match(replace(l, '\t', ' '), /[[:cntrl:]]/s))
		return false;

	l = trim(l);

	if (l == '' || substr(l, 0, 1) == '#')
		return true;

	let i = 0;

	while (i < length(l) && !(substr(l, i, 1) in [ ' ', '\t' ]))
		i++;

	let first = substr(l, 0, i);
	let rest = trim(substr(l, i));

	if (valid_mac(first) && rest != '' && substr(rest, 0, 1) != '#') {
		// MAC with the IP it is bound to
		let j = 0;

		while (j < length(rest) && !(substr(rest, j, 1) in [ ' ', '\t' ]))
			j++;

		if (!valid_net(substr(rest, 0, j)))
			return false;

		rest = trim(substr(rest, j));
	}
	else if (!valid_net(first) && !valid_mac(first) && !valid_domain(lc(first)))
		return false;

	return rest == '' || substr(rest, 0, 1) == '#';
}

// "1 234 567" (banIP groups digits with spaces) -> 1234567
function count(s) {
	s = replace(`${s ?? ''}`, /[^0-9]/gs, '');

	return length(s) ? +s : null;
}

// "6 (chains: 7, sets: 8, rules: 35)"
function elements(s) {
	let m = match(`${s ?? ''}`, /^([0-9 ]+) \(chains: ([0-9]+), sets: ([0-9]+), rules: ([0-9]+)\)/s);

	return m ? { elements: count(m[1]), chains: +m[2], sets: +m[3], rules: +m[4] } : {};
}

// "mode: reload, date / time: 2026-10-27 00:44:23, duration: 0m 2s, memory: 381.17 MB available"
function last_run(s) {
	if (type(s) != 'string')
		return null;

	let m = match(s, /mode: ([a-z]+), date \/ time: ([0-9-]+ [0-9:]+), duration: ([0-9]+)m ([0-9]+)s/s);

	return m ? { mode: m[1], time: m[2], duration: +m[3] * 60 + +m[4] } : null;
}

// banIP writes "-" for empty lists.
function names(a) {
	return filter(type(a) == 'array' ? a : [], v => type(v) == 'string' && v != '-');
}

// banIP holds a lock directory while it processes lists (and for a few seconds
// after state "active"); reload, restart and search refuse to run meanwhile.
// A lock whose process is gone is stale and does not count.
function busy(ctx) {
	if (stat(ctx.root + LOCK)?.type != 'directory')
		return false;

	let pid = read_int(ctx, PIDFILE);

	return pid != null && read(ctx, `/proc/${pid}/stat`) != null;
}

function status(ctx) {
	ctx = context(ctx);

	let rt = parse_json(read(ctx, RUNTIME));
	let e = elements(rt?.element_count);

	return {
		// active, processing, disabled, stopped, error (null: never ran)
		state: rt?.status || null,
		version: rt?.backend_ver || null,
		elements: e.elements ?? null,
		chains: e.chains ?? null,
		sets: e.sets ?? null,
		rules: e.rules ?? null,
		active_sets: names(rt?.active_feeds),
		wan_devices: names(rt?.wan_devices),
		wan_interfaces: names(rt?.wan_interfaces),
		trigger_interfaces: names(rt?.trigger_interfaces),
		uplink: names(rt?.active_uplink),
		last_run: last_run(rt?.last_run),
		nft_info: rt?.nft_info || null,
		system_info: rt?.system_info || null,
		busy: busy(ctx),
		autostart: length(glob(`${ctx.root}/etc/rc.d/S[0-9][0-9]banip`) ?? []) > 0,
		job: job_status(ctx, 'banip'),
		report_job: job_status(ctx, 'banip-report'),
		search: job_status(ctx, 'banip-search'),
	};
}

function host_of(url) {
	return match(url ?? '', /^[a-z]+:\/\/([^\/:]+)/s)?.[1];
}

// The feed catalogue banIP uses (a non-empty custom file replaces the stock one).
function feeds(ctx) {
	ctx = context(ctx);

	let custom = parse_json(read(ctx, CUSTOM_FEEDS));
	let doc = (type(custom) == 'object' && length(custom)) ? custom : parse_json(read(ctx, FEEDS));
	let out = [];

	for (let name, f in (type(doc) == 'object') ? doc : {}) {
		if (type(f) != 'object' || !match(name, /^[A-Za-z0-9_]+$/s))
			continue;

		push(out, {
			name,
			descr: f.descr ?? '',
			// in: inbound, out: outbound, inout: both
			chain: f.chain ?? 'in',
			ipv4: f.url_4 != null,
			ipv6: f.url_6 != null,
			host: host_of(f.url_4 ?? f.url_6),
		});
	}

	return {
		custom: type(custom) == 'object' && length(custom) > 0,
		feeds: sort(out, (a, b) => (a.name < b.name) ? -1 : (a.name > b.name) ? 1 : 0)
	};
}

// /etc/banip/banip.countries: "<code>\t<RIR>\t<name>"
function countries(ctx) {
	ctx = context(ctx);

	let out = [];
	let rirs = {};

	for (let l in lines(read(ctx, COUNTRIES))) {
		let f = split(trim(l), /\t+/s, 3);

		if (length(f) < 3 || !match(f[0], /^[a-z]{2}$/s) || !match(f[1], /^[A-Z]+$/s))
			continue;

		push(out, { code: f[0], rir: f[1], name: f[2] });
		rirs[f[1]] = true;
	}

	return {
		regions: sort(keys(rirs)),
		countries: sort(out, (a, b) => (a.name < b.name) ? -1 : (a.name > b.name) ? 1 : 0)
	};
}

// The raw lines of both local lists, comments included (banIP adds its own
// "# uplink added on" and "# added on" entries). limited: the file is too big
// to edit here, the lines are cut and saving is refused.
function lists(ctx) {
	ctx = context(ctx);

	let out = { limited: {} };

	for (let k, path in LISTS) {
		let text = read(ctx, path) ?? '';
		let all = split(replace(text, /\r/gs, ''), '\n');

		// a final newline does not make a line of its own
		if (length(all) && all[length(all) - 1] == '')
			pop(all);

		out.limited[k] = length(all) > MAX_LINES || length(text) > MAX_BYTES;
		out[k] = out.limited[k] ? slice(all, 0, 200) : all;
	}

	return out;
}

function run(ctx, action) {
	ctx = context(ctx);

	let a = (type(action) == 'string') ? ACTIONS[action] : null;

	if (!a)
		return 2; // INVALID_ARGUMENT

	return start(ctx, a[0], slice(a, 1));
}

// Replace a local list, then reload banIP when it is active so the change
// takes effect. Returns { job, reloaded }: reloaded is false while banIP is not
// active; job is null when banIP is busy (the list is read at its next update).
function set_list(ctx, list, items) {
	ctx = context(ctx);

	let path = LISTS[list];

	if (!path || type(items) != 'array' || length(items) > MAX_LINES)
		return 2;

	let out = [], bytes = 0;

	for (let l in items) {
		if (!valid_line(l))
			return 2;

		l = trim(replace(l, /[ \t]+$/s, ''));
		bytes += length(l) + 1;
		push(out, l);
	}

	if (bytes > MAX_BYTES)
		return 2;

	// no trailing blank lines
	while (length(out) && out[length(out) - 1] == '')
		pop(out);

	let tmp = `${ctx.root}${path}.nuci`;

	if (writefile(tmp, length(out) ? join('\n', out) + '\n' : '') == null || !rename(tmp, ctx.root + path))
		return 9; // UNKNOWN_ERROR

	let rt = parse_json(read(ctx, RUNTIME));

	if (rt?.status != 'active')
		return { job: null, reloaded: false };

	// banIP refuses a reload while it processes lists: the file is read at its next update.
	if (busy(ctx))
		return { job: null, reloaded: true };

	let job = start(ctx, 'banip', [ INIT, 'reload' ]);

	return { job: (type(job) == 'object') ? job : null, reloaded: true };
}

// Per-set figures of the last "report gen" (hits need nftables counters).
function report(ctx) {
	ctx = context(ctx);

	let doc = parse_json(read(ctx, REPORT));
	let r = (type(doc) == 'array') ? doc[0] : doc;

	if (type(r) != 'object' || type(r.sets) != 'object')
		return { available: false, sets: [] };

	let num = (v) => match(`${v ?? ''}`, /^[0-9]+$/s) ? +v : null;
	let sets = [];

	for (let name, s in r.sets)
		push(sets, {
			name,
			elements: num(s.cnt_elements),
			inbound: s.inbound == 'ON',
			outbound: s.outbound == 'ON',
			in_hits: num(s.cnt_inbound),
			out_hits: num(s.cnt_outbound),
			port: (s.port && s.port != '-') ? s.port : null,
		});

	return {
		available: true,
		time: r.timestamp ?? null,
		autoadd_allow: num(r.autoadd_allow),
		autoadd_block: num(r.autoadd_block),
		totals: {
			sets: num(r.sum_sets),
			elements: num(r.sum_cntelements),
			in_hits: num(r.sum_cntinbound),
			out_hits: num(r.sum_cntoutbound),
			syn_flood: num(r.sum_synflood),
			udp_flood: num(r.sum_udpflood),
			icmp_flood: num(r.sum_icmpflood),
			ct_invalid: num(r.sum_ctinvalid),
			tcp_invalid: num(r.sum_tcpinvalid),
			bcp38: num(r.sum_bcp38),
		},
		sets: sort(sets, (a, b) => (a.name < b.name) ? -1 : (a.name > b.name) ? 1 : 0),
	};
}

// Recent banIP messages from the system log (newest last).
function log(ctx) {
	ctx = context(ctx);

	let all = lines(ctx.run([ '/sbin/logread', '-l', '200', '-e', 'banIP' ]));
	let out = [];

	for (let l in (length(all) > MAX_LOG) ? slice(all, -MAX_LOG) : all) {
		// "Tue Oct 27 00:44:22 2026 user.info banIP-1.9.1-r2[6253]: message"
		let m = match(l, /^[A-Za-z]{3} ([A-Za-z]{3} +[0-9]+ [0-9:]{8} [0-9]{4}) [a-z]+\.([a-z]+) [^:]*: (.*)$/s);

		if (m)
			push(out, { time: m[1], level: m[2], text: m[3] });
	}

	return { lines: out };
}

// Is this IP (or network) in one of banIP's sets? (output in the job log)
function search(ctx, ip) {
	ctx = context(ctx);

	if (!valid_net(ip))
		return 2;

	return start(ctx, 'banip-search', [ INIT, 'search', ip ]);
}

// Elements of one set, or only those with hits (output in the job log).
function content(ctx, set, hits) {
	ctx = context(ctx);

	if (type(set) != 'string' || !match(set, SET_RE))
		return 2;

	return start(ctx, 'banip-search', [ INIT, 'content', set, hits ? 'true' : 'false' ]);
}

export { valid_ip4, valid_ip6, valid_net, valid_mac, valid_domain, valid_line, status, feeds, countries, lists, run, set_list, report, log, search, content };
