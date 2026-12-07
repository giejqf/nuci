// SPDX-License-Identifier: Apache-2.0
'use strict';

import { glob, stat } from 'fs';
import { context } from 'nuci.util';
import { STATUS } from 'nuci.rpc';
import { start, status as job_status } from 'nuci.job';

const INIT = '/etc/init.d/tailscale';
const ACTIONS = [ 'start', 'stop', 'restart', 'enable', 'disable' ];
const OPS = [ 'up', 'down', 'logout' ];
const CIDR_RE = /^[0-9a-fA-F.:]+\/\d{1,3}$/;
const EXIT_NODE_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_PEERS = 128;

function find_cli(root) {
	for (let p in [ '/usr/sbin/tailscale', '/usr/bin/tailscale' ])
		if (stat(`${root}${p}`))
			return p;
	return null;
}

function parse_prefs(raw) {
	let out = {
		accept_routes: false,
		advertise_exit_node: false,
		advertise_routes: [],
		exit_node: '',
		exit_node_allow_lan_access: false,
		shields_up: false,
		ssh: false,
		run_webclient: false,
		snat_subnet_routes: true,
		accept_dns: true
	};
	if (type(raw) != 'string' || trim(raw) == '')
		return out;
	let p = null;
	try {
		p = json(raw);
	} catch (e) {
		return out;
	}
	if (type(p) != 'object')
		return out;
	out.accept_routes = !!p.RouteAll;
	out.exit_node = type(p.ExitNodeID) == 'string' ? p.ExitNodeID : (type(p.ExitNodeIP) == 'string' ? p.ExitNodeIP : '');
	out.exit_node_allow_lan_access = !!p.ExitNodeAllowLANAccess;
	out.shields_up = !!p.ShieldsUp;
	out.ssh = !!p.RunSSH;
	out.run_webclient = !!p.RunWebClient;
	out.snat_subnet_routes = !p.NoSNAT;
	out.accept_dns = p.CorpDNS !== false;
	if (type(p.AdvertiseRoutes) == 'array') {
		let routes = [];
		for (let r in p.AdvertiseRoutes) {
			if (r == '0.0.0.0/0' || r == '::/0') {
				out.advertise_exit_node = true;
			} else if (type(r) == 'string' && r != '') {
				push(routes, r);
			}
		}
		out.advertise_routes = routes;
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	let cli = find_cli(c.root);
	let installed = !!(stat(`${c.root}${INIT}`) && cli);
	let enabled = length(glob(`${c.root}/etc/rc.d/S[0-9][0-9]tailscale`) ?? []) > 0;
	let svc = c.ubus?.call('service', 'list', { name: 'tailscale' })?.tailscale;
	let running = false;
	let pid = null;
	for (let k, inst in svc?.instances ?? {})
		if (inst?.running) {
			running = true;
			pid = type(inst.pid) == 'int' ? inst.pid : null;
			break;
		}
	let job = job_status(c, 'tailscale');
	delete job.log;

	let backend_state = running ? 'Unknown' : 'Stopped';
	let version = '';
	let tun = false;
	let ipv4 = '';
	let ipv6 = '';
	let tailnet = '';
	let auth_url = '';
	let health = [];
	let peers = [];
	let prefs = parse_prefs(null);

	if (installed && running && !job.running) {
		let raw = c.run([ cli, 'status', '--json' ]);
		if (type(raw) == 'string' && trim(raw) != '') {
			try {
				let st = json(raw);
				if (type(st) == 'object') {
					backend_state = type(st.BackendState) == 'string' ? st.BackendState : backend_state;
					version = type(st.Version) == 'string' ? st.Version : '';
					tun = !!st.TUN;
					auth_url = type(st.AuthURL) == 'string' ? st.AuthURL : '';
					tailnet = type(st.CurrentTailnet?.Name) == 'string' ? st.CurrentTailnet.Name : '';
					if (type(st.Health) == 'array')
						for (let h in st.Health)
							if (type(h) == 'string' && h != '')
								push(health, h);
					if (type(st.Self?.TailscaleIPs) == 'array') {
						ipv4 = st.Self.TailscaleIPs[0] ?? '';
						ipv6 = st.Self.TailscaleIPs[1] ?? '';
					}
					if (type(st.Peer) == 'object') {
						for (let k, p in st.Peer) {
							if (type(p) != 'object')
								continue;
							let dns = type(p.DNSName) == 'string' ? p.DNSName : '';
							let host = split(dns, '.')[0] || p.HostName || k;
							push(peers, {
								id: `${p.ID ?? k}`,
								hostname: host,
								ips: type(p.TailscaleIPs) == 'array' ? p.TailscaleIPs : [],
								os: type(p.OS) == 'string' ? p.OS : '',
								online: !!p.Online,
								endpoint: p.CurAddr ? p.CurAddr : (p.Relay ? `relay:${p.Relay}` : ''),
								exit_node: !!p.ExitNode,
								exit_node_option: !!p.ExitNodeOption,
								tx_bytes: +(p.TxBytes ?? 0),
								rx_bytes: +(p.RxBytes ?? 0),
								last_seen: type(p.LastSeen) == 'string' ? p.LastSeen : ''
							});
							if (length(peers) >= MAX_PEERS)
								break;
						}
					}
				}
			} catch (e) { /* ignore parse errors while starting */ }
		}
		prefs = parse_prefs(c.run([ cli, 'debug', 'prefs' ]));
	}

	return {
		installed,
		enabled,
		running,
		pid,
		backend_state,
		version,
		tun,
		ipv4,
		ipv6,
		tailnet,
		auth_url,
		health,
		peers,
		prefs,
		job
	};
}

function apply_prefs(ctx, args) {
	if (type(args) != 'object')
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let cli = find_cli(c.root);
	if (!cli)
		return STATUS.NOT_FOUND;

	let routes = [];
	if (type(args.advertise_routes) == 'array') {
		for (let r in args.advertise_routes) {
			if (type(r) != 'string' || !match(r, CIDR_RE))
				return STATUS.INVALID_ARGUMENT;
			push(routes, r);
		}
	}
	let exit_node = type(args.exit_node) == 'string' ? trim(args.exit_node) : '';
	if (exit_node != '' && !match(exit_node, EXIT_NODE_RE))
		return STATUS.INVALID_ARGUMENT;

	let adv_exit = !!args.advertise_exit_node && exit_node == '';
	let cmd = [
		cli,
		'set',
		`--accept-routes=${args.accept_routes ? 'true' : 'false'}`,
		`--advertise-exit-node=${adv_exit ? 'true' : 'false'}`,
		`--advertise-routes=${join(',', routes)}`,
		`--exit-node=${exit_node}`,
		`--shields-up=${args.shields_up ? 'true' : 'false'}`,
		`--ssh=${args.ssh ? 'true' : 'false'}`,
		`--webclient=${args.run_webclient ? 'true' : 'false'}`,
		`--snat-subnet-routes=${args.snat_subnet_routes !== false ? 'true' : 'false'}`,
		`--accept-dns=${args.accept_dns !== false ? 'true' : 'false'}`
	];
	if (exit_node != '')
		push(cmd, `--exit-node-allow-lan-access=${args.exit_node_allow_lan_access ? 'true' : 'false'}`);

	return start(c, 'tailscale', cmd);
}

function action(ctx, op) {
	if (type(op) != 'string' || index(OPS, op) < 0)
		return STATUS.INVALID_ARGUMENT;
	let c = context(ctx);
	let cli = find_cli(c.root);
	if (!cli)
		return STATUS.NOT_FOUND;
	let cmd = op == 'up' ? [ cli, 'up', '--timeout=5s' ] : [ cli, op ];
	return start(c, 'tailscale', cmd);
}

function service(ctx, act) {
	if (type(act) != 'string' || index(ACTIONS, act) < 0)
		return STATUS.INVALID_ARGUMENT;
	return start(context(ctx), 'tailscale', [ INIT, act ]);
}

export { status, apply_prefs, action, service, parse_prefs };
