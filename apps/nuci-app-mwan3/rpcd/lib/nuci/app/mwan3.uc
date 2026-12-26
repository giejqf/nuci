// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-mwan3: state of the multi-WAN manager. mwan3's tracker keeps one
// directory of small files per interface under /var/run/mwan3track (status,
// timestamps on the uptime clock, one TRACK_<ip> file per target); the
// policies' current shares come from the firewall rules mwan3 builds. Service
// actions run as a detached job (a restart takes several seconds).

'use strict';

import { glob, stat } from 'fs';
import { context, lines, read_int, read_trim } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'mwan3';
const INIT = '/etc/init.d/mwan3';
const TRACK = '/var/run/mwan3track';
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	// only the boot link: neither starts nor stops mwan3
	enable: [ INIT, 'enable' ],
	disable: [ INIT, 'disable' ],
};
const LOG_LINES = 40;
// Protocols that only carry IPv6 (dslite: IPv4 over IPv6).
const V6_PROTOS = [ 'dhcpv6', '6in4', '6rd', '6to4' ];
// uci section names (== netifd interface names) and tracking targets are
// used in file names below: allow nothing else.
const NAME_RE = /^[A-Za-z0-9_]+$/s;
const TARGET_RE = /^[0-9A-Za-z:.\-]+$/s;
const LAST_RESORT = { unreachable: true, blackhole: true, default: true };
const LOG_LINE = /^ [a-z0-9]+\.([a-z]+) (mwan3[a-z0-9-]*)\[[0-9]+\]: (.*)$/s;

function name_ok(v) {
	return type(v) == 'string' && length(v) <= 15 && match(v, NAME_RE) != null;
}

function truthy(v) {
	return (v == 'yes' || v == 'on' || v == 'true' || v == 'enabled' || +v == 1);
}

// `iptables -t mangle -S`: one chain per policy, one rule per member in use
//   -N mwan3_policy_balanced
//   -A mwan3_policy_balanced … --comment "wanb 2 5" -j MARK …   (interface, weight, total)
//   -A mwan3_policy_balanced … --comment unreachable -j MARK …  (no member online)
// `mwan3 policies` prints the same, but takes 1.7 s where this takes 0.1 s.
// -> [ { name, members: [ { interface, percent } ], fallback } ]
function parse_policies(text) {
	let out = [], by = {};

	for (let l in lines(text)) {
		let m = match(l, /^-N mwan3_policy_([A-Za-z0-9_]+)$/s);

		if (m) {
			by[m[1]] = { name: m[1], members: [], fallback: null };
			push(out, by[m[1]]);
			continue;
		}

		m = match(l, /^-A mwan3_policy_([A-Za-z0-9_]+) .*--comment ("([^"]*)"|[a-z]+) /s);

		let policy = m ? by[m[1]] : null;

		if (!policy)
			continue;

		if (LAST_RESORT[m[2]]) {
			policy.fallback = m[2];
			continue;
		}

		// the total of the first rule counts: later ones are the rest of the split
		let w = match(m[3] ?? '', /^([A-Za-z0-9_]+) ([0-9]+) ([0-9]+)$/s);

		if (!w)
			continue;

		policy.total ??= +w[3];

		if (policy.total > 0)
			push(policy.members, { interface: w[1], percent: int(+w[2] * 100 / policy.total) });
	}

	for (let p in out)
		delete p.total;

	return out;
}

// logread: "Tue Oct 27 00:46:19 2026 user.notice mwan3track[10695]: text"
function parse_log(text) {
	let out = [];

	for (let l in lines(text)) {
		// The time always takes 24 characters.
		let m = match(substr(l, 24), LOG_LINE);

		if (m)
			push(out, { time: substr(l, 0, 24), level: m[1], source: m[2], text: m[3] });
	}

	return slice(out, -LOG_LINES);
}

function uptime(c) {
	let s = read_trim(c, '/proc/uptime');
	let m = match(s ?? '', /^([0-9]+)/s);

	return m ? +m[1] : null;
}

// A timestamp file holds the uptime at which something happened (0: never);
// report seconds since then.
function since(c, up, dir, file) {
	let t = read_int(c, `${dir}/${file}`);

	return (t != null && t > 0 && up != null && up >= t) ? up - t : 0;
}

function track_info(c, name, iface, running, up) {
	let dir = `${TRACK}/${name}`;
	let targets = iface.track_ip;

	targets = (type(targets) == 'array') ? targets : (targets ? [ targets ] : []);

	let state = read_trim(c, `${dir}/STATUS`);
	let started = read_trim(c, `${dir}/STARTED`);
	let tracker = false;

	for (let n, inst in running)
		if (n == `track_${name}` && inst.running)
			tracker = true;

	let tracking = !length(targets) ? 'disabled'
		: tracker ? ((started == '0') ? 'paused' : (started == '1') ? 'active' : 'down')
		: 'down';
	let list = [];

	for (let ip in targets) {
		if (type(ip) != 'string' || length(ip) > 255 || !match(ip, TARGET_RE))
			continue;

		push(list, {
			ip,
			// "up", "down" or "skipped"
			state: read_trim(c, `${dir}/TRACK_${ip}`) ?? 'unknown',
			// only written when quality checking is on
			latency: read_int(c, `${dir}/LATENCY_${ip}`),
			loss: read_int(c, `${dir}/LOSS_${ip}`),
		});
	}

	return {
		name,
		enabled: truthy(iface.enabled),
		family: iface.family ?? 'ipv4',
		// "online", "offline", "connecting", "disconnecting", "disabled", "unknown"
		status: state ?? 'unknown',
		tracking,
		online: since(c, up, dir, 'ONLINE'),
		offline: since(c, up, dir, 'OFFLINE'),
		score: read_int(c, `${dir}/SCORE`),
		lost: read_int(c, `${dir}/LOST`),
		turn: read_int(c, `${dir}/TURN`),
		targets: list,
	};
}

function status(ctx) {
	let c = context(ctx);

	let svc = c.ubus?.call('service', 'list', { name: NAME })?.[NAME];
	let instances = svc?.instances ?? {};
	let running = false;

	for (let n, inst in instances)
		if (inst.running)
			running = true;

	let up = uptime(c);
	let ifaces = [];

	c.uci?.foreach('mwan3', 'interface', (s) => {
		if (!name_ok(s['.name']))
			return;

		let info = track_info(c, s['.name'], s, instances, up);
		let net = c.ubus?.call(`network.interface.${s['.name']}`, 'status', {});

		info.up = (net?.up == true);
		info.uptime = net?.uptime ?? 0;
		push(ifaces, info);
	});

	// Only the names: the network config holds passwords and keys.
	let networks = [];
	c.uci?.foreach('network', 'interface', (s) => {
		if (s['.name'] != 'loopback' && name_ok(s['.name']))
			push(networks, { name: s['.name'], ipv6: (s.proto in V6_PROTOS) });
	});

	// The rules only exist while mwan3 runs.
	let policies = (cmd) => running ? parse_policies(c.run([ cmd, '-t', 'mangle', '-w', '-S' ])) : [];

	return {
		installed: stat(`${c.root}${INIT}`) != null,
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${NAME}`) ?? []) > 0,
		running,
		interfaces: ifaces,
		networks,
		policies: {
			ipv4: policies('/usr/sbin/iptables'),
			ipv6: policies('/usr/sbin/ip6tables'),
		},
		log: parse_log(c.run([ '/sbin/logread', '-e', NAME ])),
		job: job_status(c, NAME),
	};
}

function service(ctx, action) {
	ctx = context(ctx);

	if (type(action) != 'string' || !ACTIONS[action])
		return STATUS.INVALID_ARGUMENT;

	let argv = ACTIONS[action];

	return start(ctx, NAME, argv);
}

export { parse_policies, parse_log, status, service };
