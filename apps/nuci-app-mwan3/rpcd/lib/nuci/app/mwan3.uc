// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-mwan3: state of the multi-WAN manager. mwan3's tracker keeps one
// directory of small files per interface under /var/run/mwan3track (status,
// timestamps on the uptime clock, one TRACK_<ip> file per target); the
// policies' current weights come from `mwan3 policies`. Service actions run
// as a detached job (a restart takes several seconds).

'use strict';

import { glob } from 'fs';
import { context, lines, read_int, read_trim } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'mwan3';
const INIT = '/etc/init.d/mwan3';
const CLI = '/usr/sbin/mwan3';
const TRACK = '/var/run/mwan3track';
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	enable: [ '/bin/sh', '-c', `${INIT} enable && ${INIT} start` ],
	// only the boot link: a running mwan3 keeps managing the uplinks
	disable: [ INIT, 'disable' ],
};
const LOG_LINES = 40;
// uci section names (== netifd interface names) and tracking targets are
// used in file names below: allow nothing else.
const NAME_RE = /^[A-Za-z0-9_]{1,15}$/;
const TARGET_RE = /^[0-9A-Za-z:.\-]{1,255}$/;
const LAST_RESORT = { unreachable: true, blackhole: true, default: true };

function truthy(v) {
	return (v == 'yes' || v == 'on' || v == 'true' || v == 'enabled' || +v == 1);
}

// `mwan3 policies`:
//   Current ipv4 policies:
//   balanced:
//    wanb (40%)
//    wan (60%)
//
//   Current ipv6 policies:
//   balanced:
//    unreachable
// -> { ipv4: [ { name, members: [ { interface, percent } ], fallback } ], ipv6: [...] }
function parse_policies(text) {
	let out = { ipv4: [], ipv6: [] };
	let family = null;
	let cur = null;

	for (let l in lines(text)) {
		let m = match(l, /^Current (ipv[46]) policies:$/);

		if (m) {
			family = m[1];
			cur = null;
			continue;
		}

		if (!family)
			continue;

		m = match(l, /^([A-Za-z0-9_]+):$/);

		if (m) {
			cur = { name: m[1], members: [], fallback: null };
			push(out[family], cur);
			continue;
		}

		m = match(l, /^ +([A-Za-z0-9_]+)( \(([0-9]+)%\))?$/);

		if (!m || !cur)
			continue;

		if (m[3] != null)
			push(cur.members, { interface: m[1], percent: +m[3] });
		else if (LAST_RESORT[m[1]])
			cur.fallback = m[1];
	}

	return out;
}

// logread: "Tue Oct 27 00:46:19 2026 user.notice mwan3track[10695]: text"
function parse_log(text) {
	let out = [];

	for (let l in lines(text)) {
		let m = match(l, /^(.{24}) [a-z0-9]+\.([a-z]+) (mwan3[a-z0-9-]*)\[[0-9]+\]: (.*)$/);

		if (m)
			push(out, { time: m[1], level: m[2], source: m[3], text: m[4] });
	}

	return slice(out, -LOG_LINES);
}

function uptime(c) {
	let s = read_trim(c, '/proc/uptime');
	let m = match(s ?? '', /^([0-9]+)/);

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
		if (type(ip) != 'string' || !match(ip, TARGET_RE))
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
		if (!match(s['.name'], NAME_RE))
			return;

		let info = track_info(c, s['.name'], s, instances, up);
		let net = c.ubus?.call(`network.interface.${s['.name']}`, 'status', {});

		info.up = (net?.up == true);
		info.uptime = net?.uptime ?? 0;
		push(ifaces, info);
	});

	return {
		enabled: length(glob(`${c.root}/etc/rc.d/S*${NAME}`) ?? []) > 0,
		running,
		interfaces: ifaces,
		// `mwan3 policies` needs the iptables rules that only exist while it runs
		policies: running ? parse_policies(c.run([ CLI, 'policies' ])) : { ipv4: [], ipv6: [] },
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
