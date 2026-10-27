// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-pbr: state of the policy based routing service (pbr, nft mode),
// the interfaces its policies can target, its status report and the service
// actions as a detached job.
//
// Where the facts come from (pbr 1.2.x on OpenWrt 25.12, checked on the lab):
//  - procd keeps the last run's data on the "main" instance of the service:
//    gateways, errors, warnings, mode (`ubus call service list`);
//  - "running" is pbr's own test: its lock file plus the pbr_prerouting chain
//    in the fw4 table;
//  - `/etc/init.d/pbr status` prints a human report (nft chains, routing
//    tables); it is returned as text for display.

'use strict';

import { glob, stat } from 'fs';
import { context, lines, read } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'pbr';
const INIT = '/etc/init.d/pbr';
const UCI = '/sbin/uci';
const LOCK = '/var/run/pbr.lock';
const REPORT_LIMIT = 128 * 1024;
// Fixed command lines: the action only selects one. Enable and disable also
// keep pbr's own `enabled` option in step, as pbr's init script expects.
const ACTIONS = {
	start: [ INIT, 'start' ],
	stop: [ INIT, 'stop' ],
	restart: [ INIT, 'restart' ],
	reload: [ INIT, 'reload' ],
	enable: [ '/bin/sh', '-c',
		`${UCI} set pbr.config.enabled=1 && ${UCI} commit pbr && ${INIT} enable && ${INIT} start` ],
	disable: [ '/bin/sh', '-c',
		`${INIT} stop; ${INIT} disable; ${UCI} set pbr.config.enabled=0 && ${UCI} commit pbr` ],
};
// Protocols (and device name prefixes) pbr treats as tunnels: they are
// offered as policy targets without being listed in supported_interface.
const TUNNEL_PROTO = /^(wireguard|l2tp|openconnect|pptp|dslite|openvpn)/;
const TUNNEL_DEV = /^(tun|tap|wt|tailscale|vpn_)/;

function as_list(v) {
	if (type(v) == 'array')
		return v;

	return (type(v) == 'string' && length(trim(v))) ? split(trim(v), /[ \t]+/) : [];
}

function word_in(list, w) {
	return index(list, w) >= 0;
}

// Interfaces a policy can send traffic through: pbr's is_supported_interface
// over the network config (not LAN, not disabled; listed explicitly, or
// uplink / wan-named / tunnel, unless ignored), plus the explicit extras.
function interfaces(ctx) {
	let c = context(ctx);
	let supported = as_list(c.uci?.get('pbr', 'config', 'supported_interface'));
	let ignored = as_list(c.uci?.get('pbr', 'config', 'ignored_interface'));
	let lan = as_list(c.uci?.get('pbr', 'config', 'lan_device'));
	let ipv6 = c.uci?.get('pbr', 'config', 'ipv6_enabled') == '1';
	let up4 = c.uci?.get('pbr', 'config', 'uplink_interface') ?? 'wan';
	let up6 = ipv6 ? (c.uci?.get('pbr', 'config', 'uplink_interface6') ?? 'wan6') : null;
	let out = [];

	c.uci?.foreach('network', 'interface', (s) => {
		let name = s['.name'];
		let dev = `${s.device ?? s.ifname ?? ''}`;
		let proto = s.proto ?? '';

		if (name == 'loopback' || s.disabled == '1' || word_in(lan, dev))
			return;

		// With IPv6 on, a separate IPv6 uplink is not a policy target.
		if (ipv6 && up4 != up6 && name == up6)
			return;

		let wan6named = !!match(name, /^wan.*6$/) || !!match(name, /wan6$/);
		let wan = (name == up4 || name == up6) ||
			(wan6named ? ipv6 : (!!match(name, /^wan/) || !!match(name, /wan$/)));
		// A WireGuard interface with a listen port is a server, not a gateway.
		let tunnel = (!!match(proto, TUNNEL_PROTO) || !!match(dev, TUNNEL_DEV)) &&
			!(match(proto, /^wireguard/) && length(s.listen_port ?? '') > 0);

		if (word_in(supported, name) || (!word_in(ignored, name) && (wan || tunnel)))
			push(out, name);
	});

	for (let name in supported)
		if (!word_in(out, name))
			push(out, name);

	if (c.uci?.get('pbr', 'config', 'webui_show_ignore_target') == '1')
		push(out, 'ignore');

	return out;
}

// Dnsmasq's compile time options line: "... no-ipset nftset no-auth ...".
function dnsmasq_features(text) {
	for (let l in lines(text)) {
		let m = match(l, /^Compile time options:(.*)$/);

		if (m)
			return split(trim(m[1]), /[ \t]+/);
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

function version(c) {
	let m = match(read(c, INIT) ?? '', /\nreadonly PKG_VERSION='([^']+)'/);

	return m ? m[1] : null;
}

function items(list) {
	let out = [];

	for (let i in (type(list) == 'array') ? list : [])
		if (type(i) == 'object')
			// info is one string, or a list of values for messages with several.
			push(out, {
				code: `${i.code ?? ''}`,
				info: (type(i.info) == 'array') ? join(', ', i.info) : `${i.info ?? ''}`,
			});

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
	let data = c.ubus?.call('service', 'list', { name: NAME })?.[NAME]?.instances?.main?.data;
	let chain = (installed && read(c, LOCK) != null)
		? c.run([ '/usr/sbin/nft', 'list', 'chain', 'inet', 'fw4', 'pbr_prerouting' ])
		: null;
	let running = length(chain ?? '') > 0;

	return {
		installed,
		version: version(c),
		// pbr's own switch: the service refuses to start while it is 0.
		enabled: c.uci?.get('pbr', 'config', 'enabled') == '1',
		boot: length(glob(`${c.root}/etc/rc.d/S*${NAME}`) ?? []) > 0,
		running,
		mode: data?.mode ?? null,
		gateways: running ? gateways(data?.gateways) : [],
		errors: items(data?.errors),
		warnings: items(data?.warnings),
		interfaces: interfaces(c),
		platform: platform(c),
		job: job_status(c, NAME),
	};
}

// `/etc/init.d/pbr status` without colours, bounded.
function report(ctx) {
	let c = context(ctx);
	let text = replace(c.run([ INIT, 'status' ]) ?? '', /\x1b\[[0-9;]*m/g, '');
	let truncated = length(text) > REPORT_LIMIT;

	if (truncated)
		text = substr(text, 0, REPORT_LIMIT);

	return { output: text, truncated };
}

function service(ctx, action) {
	ctx = context(ctx);

	let argv = ACTIONS[action];

	if (type(action) != 'string' || !argv)
		return STATUS.INVALID_ARGUMENT;

	return start(ctx, NAME, argv);
}

export { interfaces, dnsmasq_features, platform, status, report, service };
