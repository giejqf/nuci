// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-pbr: state of the policy based routing service (pbr, nft mode),
// the interfaces its policies can target, its status report and the service
// actions as a detached job.
//
// Where the facts come from (pbr 1.2.4 on OpenWrt 25.12.7, checked on the lab):
//  - procd keeps the last run's data on the service itself: version, gateways,
//    errors, warnings, interfaces (`ubus call service list`; before 1.2.4 it
//    sat on the "main" instance);
//  - "running" is the lock file plus the pbr_prerouting chain in the fw4 table;
//  - `/etc/init.d/pbr status -d` prints a human report (nft chains, routing
//    tables); it is returned as text for display.

'use strict';

import { glob, open, stat } from 'fs';
import { context, lines, read } from 'nuci.util';
import { JOBS, start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'pbr';
const REPORT = 'pbr-report';
const INIT = '/etc/init.d/pbr';
const UCI = '/sbin/uci';
const LOCK = '/var/run/pbr.lock';
const REPORT_LIMIT = 128 * 1024;
// Fixed command lines: the action only selects one. pbr refuses to start while
// its own `enabled` option is 0, which is how the package ships, with the boot
// link in place. Starting it by hand turns the option on and takes the link
// away, so the service still starts at boot only when that was asked for.
const SWITCH_ON = `[ "$(${UCI} -q get pbr.config.enabled)" = 1 ] || ` +
	`{ ${INIT} disable; ${UCI} set pbr.config.enabled=1 && ${UCI} commit pbr; } && `;
const ACTIONS = {
	start: [ '/bin/sh', '-c', `${SWITCH_ON}${INIT} start` ],
	stop: [ INIT, 'stop' ],
	restart: [ '/bin/sh', '-c', `${SWITCH_ON}${INIT} restart` ],
	reload: [ INIT, 'reload' ],
	enable: [ '/bin/sh', '-c',
		`${UCI} set pbr.config.enabled=1 && ${UCI} commit pbr && ${INIT} enable` ],
	disable: [ INIT, 'disable' ],
};
// Protocols (and device name prefixes) pbr treats as tunnels: they are
// offered as policy targets without being listed in supported_interface.
const TUNNEL_PROTO = /^(wireguard|l2tp|openconnect|pptp|dslite|openvpn|xfrm)/s;
const TUNNEL_DEV = /^(tun|tap|wt|tailscale|vpn_)/s;

function as_list(v) {
	if (type(v) == 'array')
		return v;

	return (type(v) == 'string' && length(trim(v))) ? split(trim(v), /[ \t]+/s) : [];
}

function word_in(list, w) {
	return index(list, w) >= 0;
}

// Interfaces a policy can send traffic through. A running service publishes
// its own list; otherwise this is pbr's is_supported_interface over the network
// config: not LAN, not disabled; listed explicitly, or uplink / wan-named /
// tunnel unless ignored. Explicit entries that are no network interface
// (xray_1080) come on top.
function interfaces(ctx, published) {
	let c = context(ctx);
	let option = (name) => c.uci?.get('pbr', 'config', name);
	let supported = as_list(option('supported_interface'));
	let ignored = as_list(option('ignored_interface'));
	let lan = as_list(option('lan_device') ?? 'br-lan');
	let ipv6 = option('ipv6_enabled') == '1';
	let up4 = option('uplink_interface') ?? 'wan';
	let up6 = ipv6 ? (option('uplink_interface6') ?? 'wan6') : null;
	let known = {};
	let out = [];

	c.uci?.foreach('network', 'interface', (s) => {
		let name = s['.name'];
		let dev = `${s.device ?? s.ifname ?? ''}`;
		let proto = s.proto ?? '';

		known[name] = true;

		if (name == 'loopback' || s.disabled == '1' || word_in(lan, dev))
			return;

		let wan6named = !!match(name, /wan.*6$/s);
		let wan = (name == up4 || name == up6) ||
			(wan6named ? ipv6 : !!match(name, /wan/s));
		// A WireGuard interface with a listen port is a server, not a gateway.
		let tunnel = (!!match(proto, TUNNEL_PROTO) || !!match(dev, TUNNEL_DEV)) &&
			!(match(proto, /^wireguard/s) && length(s.listen_port ?? '') > 0);

		if (word_in(supported, name) || (!word_in(ignored, name) && (wan || tunnel)))
			push(out, name);
	});

	if (type(published) == 'array' && length(published))
		out = filter(published, (n) => type(n) == 'string');
	else {
		if (!word_in(ignored, 'tor') && (stat(`${c.root}/etc/tor/torrc`)?.size ?? 0) > 0)
			push(out, 'tor');

		// Leaves matching traffic to the normal routing.
		push(out, 'ignore');
	}

	for (let name in supported)
		if (!known[name] && !word_in(out, name))
			push(out, name);

	return out;
}

// Dnsmasq's compile time options line: "... no-ipset nftset no-auth ...".
function dnsmasq_features(text) {
	for (let l in lines(text)) {
		let m = match(l, /^Compile time options:(.*)$/s);

		if (m)
			return split(trim(m[1]), /[ \t]+/s);
	}

	return null;
}

function platform(ctx) {
	let c = context(ctx);
	let features = dnsmasq_features(c.run([ '/usr/sbin/dnsmasq', '--version' ]));

	return {
		nft: stat(`${c.root}/usr/sbin/nft`) != null,
		dnsmasq: features != null,
		// The "dnsmasq.nftset" resolver set (domain policies) needs dnsmasq-full.
		dnsmasq_nftset: features != null && word_in(features, 'nftset'),
	};
}

// The service publishes its version while it runs; else ask its sources.
function version(c, published) {
	let m = match(read(c, '/lib/pbr/pkg.uc') ?? '', /version: '([^']+)'/s);

	return published ?? (m ? m[1] : null);
}

function items(list) {
	let out = [];

	for (let i in (type(list) == 'array') ? list : [])
		if (type(i) == 'object')
			push(out, { code: `${i.code ?? ''}`, info: trim(`${i.info ?? ''}`) });

	return out;
}

function gateways(list) {
	let out = [];

	for (let g in (type(list) == 'array') ? list : [])
		if (type(g) == 'object' && length(g.name ?? '') > 0)
			push(out, {
				name: g.name,
				device_ipv4: g.device_ipv4 ?? '',
				gateway_ipv4: g.gateway_ipv4 ?? '',
				device_ipv6: g.device_ipv6 ?? '',
				gateway_ipv6: g.gateway_ipv6 ?? '',
				default: !!g.default,
				table_id: g.table_id ?? '',
				mark: g.mark ?? '',
				priority: g.priority ?? '',
			});

	return out;
}

function status(ctx) {
	let c = context(ctx);
	let installed = read(c, INIT) != null;
	let data = c.ubus?.call('service', 'list', { name: NAME })?.[NAME]?.data;
	let chain = (installed && read(c, LOCK) != null)
		? c.run([ '/usr/sbin/nft', 'list', 'chain', 'inet', 'fw4', 'pbr_prerouting' ])
		: null;
	let running = length(chain ?? '') > 0;

	return {
		installed,
		version: version(c, data?.version),
		// pbr's own switch: the service refuses to start while it is 0.
		enabled: c.uci?.get('pbr', 'config', 'enabled') == '1',
		boot: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]${NAME}`) ?? []) > 0,
		running,
		gateways: running ? gateways(data?.gateways) : [],
		errors: items(data?.errors),
		warnings: items(data?.warnings),
		interfaces: interfaces(c, running ? data?.interfaces : null),
		platform: platform(c),
		job: job_status(c, NAME),
	};
}

// `/etc/init.d/pbr status -d` without colours, bounded. Without -d, pbr 1.2.4
// prints only its mode and file name. It walks the whole ruleset, which takes
// seconds on a slow router, so it runs as a job: `refresh` starts a new one,
// and the output is empty until it is done.
function report(ctx, refresh) {
	let c = context(ctx);
	let rc = refresh ? start(c, REPORT, [ INIT, 'status', '-d' ]) : null;

	// 6: the previous report is still being written.
	if (type(rc) == 'int' && rc != STATUS.PERMISSION_DENIED)
		return rc;

	let running = job_status(c, REPORT).running;
	let f = running ? null : open(`${c.root}${JOBS}/${REPORT}/log`, 'r');
	let text = f?.read(REPORT_LIMIT + 1) ?? '';
	f?.close();

	return {
		running,
		output: replace(substr(text, 0, REPORT_LIMIT), /\x1b\[[0-9;]*m/gs, ''),
		truncated: length(text) > REPORT_LIMIT,
	};
}

function service(ctx, action) {
	ctx = context(ctx);

	let argv = ACTIONS[action];

	if (type(action) != 'string' || !argv)
		return STATUS.INVALID_ARGUMENT;

	return start(ctx, NAME, argv);
}

export { interfaces, dnsmasq_features, platform, status, report, service };
