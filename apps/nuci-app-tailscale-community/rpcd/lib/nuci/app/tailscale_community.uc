// SPDX-License-Identifier: Apache-2.0
//
// Tailscale through its own CLI: state, preferences and sign-in. Every CLI
// call has a time limit, as rpcd answers nobody else meanwhile.
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/tailscale';
const CLI = '/usr/libexec/nuci/tailscale-cli';
const QUERY_LIMIT = '3';
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];
// `up` gets time to reach the control server and obtain a sign-in address.
const OPS = { up: '15', down: '10', logout: '10' };
const MAX_PEERS = 128;
const MAX_ROUTES = 64;

/** Boolean preferences: argument, field of `tailscale debug prefs`, flag. */
const SWITCHES = [
	[ 'accept_routes', 'RouteAll', '--accept-routes' ],
	[ 'advertise_exit_node', null, '--advertise-exit-node' ],
	[ 'exit_node_allow_lan_access', 'ExitNodeAllowLANAccess', '--exit-node-allow-lan-access' ],
	[ 'shields_up', 'ShieldsUp', '--shields-up' ],
	[ 'ssh', 'RunSSH', '--ssh' ],
	[ 'run_webclient', 'RunWebClient', '--webclient' ],
	[ 'snat_subnet_routes', null, '--snat-subnet-routes' ],
	[ 'accept_dns', 'CorpDNS', '--accept-dns' ]
];

function text(v) {
	return type(v) == 'string' ? v : '';
}

function query(c, args) {
	try {
		let out = json(c.run([ CLI, QUERY_LIMIT, ...args ]) ?? '');
		return type(out) == 'object' ? out : null;
	} catch (e) {
		return null;
	}
}

// A subnet in the form the CLI accepts: no bits set after the prefix. The
// default routes belong to the exit node preference.
function valid_route(route) {
	let m = type(route) == 'string' ? match(route, /^([0-9A-Fa-f:.]+)\/([0-9]{1,3})$/s) : null;
	let addr = m ? iptoarr(m[1]) : null;
	let bits = m ? int(m[2], 10) : 0;
	if (!addr || bits < 1 || bits > length(addr) * 8)
		return false;
	for (let i, byte in addr) {
		let host = 8 - min(8, max(0, bits - i * 8));
		if (byte & ((1 << host) - 1))
			return false;
	}
	return true;
}

// The CLI takes an exit node by address, but reports it by an internal ID.
function exit_node(prefs, peers) {
	if (text(prefs?.AutoExitNode) != '' || prefs?.ExitNodeID == 'auto:any')
		return 'auto:any';
	let id = text(prefs?.ExitNodeID);
	if (id != '')
		for (let key, peer in peers)
			if (peer?.ID == id && peer.TailscaleIPs?.[0])
				return peer.TailscaleIPs[0];
	return text(prefs?.ExitNodeIP) || id;
}

function preferences(prefs, peers) {
	let out = {};
	for (let s in SWITCHES)
		if (s[1])
			out[s[0]] = !!prefs?.[s[1]];
	let routes = type(prefs?.AdvertiseRoutes) == 'array' ? prefs.AdvertiseRoutes : [];
	out.advertise_exit_node = '0.0.0.0/0' in routes || '::/0' in routes;
	out.advertise_routes = filter(routes, (r) => r != '0.0.0.0/0' && r != '::/0');
	out.snat_subnet_routes = !prefs?.NoSNAT;
	out.exit_node = exit_node(prefs, peers);
	return out;
}

function peer_info(key, p) {
	return {
		id: `${p.ID ?? key}`,
		hostname: split(text(p.DNSName), '.')[0] || text(p.HostName) || key,
		ips: type(p.TailscaleIPs) == 'array' ? p.TailscaleIPs : [],
		os: text(p.OS),
		online: !!p.Online,
		address: text(p.CurAddr),
		relay: text(p.Relay),
		exit_node_option: !!p.ExitNodeOption,
		tx_bytes: +(p.TxBytes ?? 0),
		rx_bytes: +(p.RxBytes ?? 0),
		last_seen: text(p.LastSeen)
	};
}

// A job without its log, but with what a failed command said last.
function job_info(c, name) {
	let job = job_status(c, name);
	let said = trim(job.log ?? '');
	delete job.log;
	if (job.rc && name == 'tailscale-cli')
		job.error = substr(said, max(0, length(said) - 500));
	return job;
}

function status(ctx) {
	let c = context(ctx);
	let service = c.ubus?.call('service', 'list', { name: 'tailscale' })?.tailscale;
	let pid = null;
	for (let name, instance in service?.instances ?? {})
		if (instance?.running)
			pid = instance.pid ?? 0;
	let out = {
		installed: !!(stat(`${c.root}${INIT}`) && stat(`${c.root}/usr/sbin/tailscale`)),
		enabled: length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]tailscale`) ?? []) > 0,
		running: pid != null,
		pid,
		backend_state: '',
		version: '',
		tun: false,
		ips: [],
		tailnet: '',
		login_pending: false,
		health: [],
		peers: [],
		peer_count: 0,
		prefs: null,
		job: job_info(c, 'tailscale'),
		cli: job_info(c, 'tailscale-cli')
	};
	let st = out.installed && out.running ? query(c, [ 'status', '--json' ]) : null;
	if (!st)
		return out;

	out.backend_state = text(st.BackendState);
	out.version = split(text(st.Version), '-')[0];
	out.tun = !!st.TUN;
	out.ips = type(st.Self?.TailscaleIPs) == 'array' ? st.Self.TailscaleIPs : [];
	out.tailnet = text(st.CurrentTailnet?.Name);
	// The address itself lets anyone add this router to their own tailnet:
	// see login_url.
	out.login_pending = text(st.AuthURL) != '';
	if (type(st.Health) == 'array')
		out.health = filter(st.Health, (h) => type(h) == 'string' && h != '');

	let peers = type(st.Peer) == 'object' ? st.Peer : {};
	let list = [];
	for (let key, peer in peers)
		if (type(peer) == 'object')
			push(list, peer_info(key, peer));
	sort(list, (a, b) => (b.online - a.online) || (a.hostname < b.hostname ? -1 : 1));
	out.peer_count = length(list);
	out.peers = slice(list, 0, MAX_PEERS);

	let prefs = query(c, [ 'debug', 'prefs' ]);
	if (prefs)
		out.prefs = preferences(prefs, peers);
	return out;
}

// Where to sign in. Needs write access, unlike the rest of the state.
function login_url(ctx) {
	let url = text(query(context(ctx), [ 'status', '--json' ])?.AuthURL);
	return { url: match(url, /^https?:\/\/[!-~]+$/s) ? url : '' };
}

// Changes the given preferences and leaves the others alone.
function apply_prefs(ctx, args) {
	let cmd = [ CLI, '10', 'set' ];
	for (let s in SWITCHES)
		if (args?.[s[0]] != null)
			push(cmd, `${s[2]}=${args[s[0]] ? 'true' : 'false'}`);

	if (args?.advertise_routes != null) {
		let routes = args.advertise_routes;
		if (length(routes) > MAX_ROUTES || length(filter(routes, (r) => !valid_route(r))))
			return STATUS.INVALID_ARGUMENT;
		push(cmd, `--advertise-routes=${join(',', routes)}`);
	}
	if (args?.exit_node != null) {
		let node = args.exit_node;
		if (node != '' && node != 'auto:any' && !iptoarr(node))
			return STATUS.INVALID_ARGUMENT;
		push(cmd, `--exit-node=${node}`);
	}
	if (length(cmd) == 3)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'tailscale-cli', cmd);
}

function action(ctx, op) {
	let limit = type(op) == 'string' ? OPS[op] : null;
	if (!limit)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'tailscale-cli', [ CLI, limit, op ]);
}

function service(ctx, act) {
	if (!(act in ACTIONS))
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'tailscale', [ INIT, act ]);
}

export { status, login_url, apply_prefs, action, service, valid_route };
