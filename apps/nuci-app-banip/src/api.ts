// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.banip (AGENTS.md rule 5; fixture: docs/ubus-contracts/nuci.banip.json).

import type { HostContext } from '@nuci/app-sdk';

export interface Job {
	name: string;
	running: boolean;
	command?: string;
	started?: number | null;
	finished?: number | null;
	rc?: number | null;
	log?: string;
}
export interface BanipStatus {
	/** active, processing, disabled, stopped, error; null: never ran. */
	state: string | null;
	version: string | null;
	elements: number | null;
	chains: number | null;
	sets: number | null;
	rules: number | null;
	/** Names of the nftables sets in table inet banIP (allowlist.v4, country.de.v4, ...). */
	active_sets: string[];
	wan_devices: string[];
	wan_interfaces: string[];
	trigger_interfaces: string[];
	uplink: string[];
	/** Local time as banIP logged it; duration in seconds. */
	last_run: { mode: string; time: string; duration: number } | null;
	nft_info: string | null;
	system_info: string | null;
	/** banIP is processing lists: reload, restart and lookups are refused for now. */
	busy: boolean;
	autostart: boolean;
	job: Job;
	report_job: Job;
	search: Job;
}
export interface Feed {
	name: string;
	descr: string;
	/** Default direction: in, out or inout. */
	chain: 'in' | 'out' | 'inout';
	ipv4: boolean;
	ipv6: boolean;
	host?: string;
}
export interface Country {
	code: string;
	rir: string;
	name: string;
}
export interface Lists {
	allow: string[];
	block: string[];
	/** The file is too big to edit here: the lines are cut and saving is refused. */
	limited: Record<ListName, boolean>;
}
export interface SetReport {
	name: string;
	elements: number | null;
	inbound: boolean;
	outbound: boolean;
	/** Packet counters (null for sets without a rule; zero unless counters are on). */
	in_hits: number | null;
	out_hits: number | null;
	port: string | null;
}
export interface Report {
	available: boolean;
	time?: string | null;
	autoadd_allow?: number | null;
	autoadd_block?: number | null;
	totals?: Record<
		| 'sets'
		| 'elements'
		| 'in_hits'
		| 'out_hits'
		| 'syn_flood'
		| 'udp_flood'
		| 'icmp_flood'
		| 'ct_invalid'
		| 'tcp_invalid'
		| 'bcp38',
		number | null
	>;
	sets: SetReport[];
}
export interface LogEntry {
	time: string;
	level: string;
	text: string;
}
export type ListName = 'allow' | 'block';
export type Action = 'reload' | 'restart' | 'start' | 'stop' | 'enable' | 'disable' | 'report';

export const banipApi = (host: HostContext) => ({
	status: () => host.call<BanipStatus>('nuci.banip', 'status'),
	feeds: () => host.call<{ custom: boolean; feeds: Feed[] }>('nuci.banip', 'feeds'),
	countries: () =>
		host.call<{ regions: string[]; countries: Country[] }>('nuci.banip', 'countries'),
	lists: () => host.call<Lists>('nuci.banip', 'lists'),
	report: () => host.call<Report>('nuci.banip', 'report'),
	log: () => host.call<{ lines: LogEntry[] }>('nuci.banip', 'log'),
	run: (action: Action) => host.call<Job>('nuci.banip', 'run', { action }),
	/** Replace a local list; banIP reloads when active (job null: not active, or busy). */
	setList: (list: ListName, lines: string[]) =>
		host.call<{ job: Job | null; reloaded: boolean }>('nuci.banip', 'set_list', {
			list,
			lines,
		}),
	search: (ip: string) => host.call<Job>('nuci.banip', 'search', { ip }),
	content: (set: string, hits: boolean) => host.call<Job>('nuci.banip', 'content', { set, hits }),
});

function ip4(s: string): boolean {
	const p = s.split('.');
	return p.length === 4 && p.every((o) => /^(0|[1-9][0-9]{0,2})$/.test(o) && Number(o) <= 255);
}
function ip6(s: string): boolean {
	if (!/^[0-9A-Fa-f:]+$/.test(s) || s.includes(':::')) return false;
	const halves = s.split('::');
	if (halves.length > 2) return false;
	const groups = (x: string) => (x === '' ? [] : x.split(':'));
	const all = [
		...groups(halves[0] ?? ''),
		...(halves.length === 2 ? groups(halves[1] ?? '') : []),
	];
	if (!all.every((g) => /^[0-9A-Fa-f]{1,4}$/.test(g))) return false;
	return halves.length === 2 ? all.length < 8 : all.length === 8;
}
/** IPv4 or IPv6 address with an optional prefix length. */
export function validNet(s: string): boolean {
	const p = s.split('/');
	if (p.length > 2) return false;
	const v4 = ip4(p[0] ?? '');
	if (!v4 && !ip6(p[0] ?? '')) return false;
	if (p.length === 2) {
		if (!/^[0-9]{1,3}$/.test(p[1] ?? '')) return false;
		if (Number(p[1]) > (v4 ? 32 : 128)) return false;
	}
	return true;
}
const MAC_RE = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}(\/([0-9]|[1-3][0-9]|4[0-8]))?$/;
const LABEL = '[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?';
const DOMAIN_RE = new RegExp(`^(${LABEL}\\.)+[a-z]+$`);

/**
 * One line of a local list: blank, a comment, or an address / network /
 * MAC (with an optional IP) / domain, optionally followed by a comment.
 * Same rule as the router (nuci.app.banip valid_line).
 */
export function validLine(line: string): boolean {
	// eslint-disable-next-line no-control-regex
	if (line.length > 300 || /[\x00-\x08\x0a-\x1f\x7f]/.test(line)) return false;
	const l = line.trim();
	if (l === '' || l.startsWith('#')) return true;
	const m = /^(\S+)(?:\s+(.*))?$/.exec(l);
	if (!m) return false;
	const first = m[1] ?? '';
	let rest = (m[2] ?? '').trim();
	if (MAC_RE.test(first) && rest !== '' && !rest.startsWith('#')) {
		const n = /^(\S+)(?:\s+(.*))?$/.exec(rest);
		if (!n || !validNet(n[1] ?? '')) return false;
		rest = (n[2] ?? '').trim();
	} else if (
		!validNet(first) &&
		!MAC_RE.test(first) &&
		!(first.length <= 253 && DOMAIN_RE.test(first.toLowerCase()))
	) {
		return false;
	}
	return rest === '' || rest.startsWith('#');
}

// Field validators (return an i18n key, or null when valid).

/** Interface and device names: letters, digits, dot, underscore, dash. */
export const ifname = (s: string) =>
	/^[A-Za-z0-9_.-]{1,15}$/.test(s) ? null : 'banip.name_invalid';
/** "tcp 80 443-445": a protocol, then ports or port ranges. */
export const allowflag = (s: string) =>
	s === '' || /^(tcp|udp)( [0-9]{1,5}(-[0-9]{1,5})?)+$/.test(s)
		? null
		: 'banip.allowflag_invalid';
/** Expiry of automatic blocklist entries: 30ms .. 14d, units can be combined ("1h30m"). */
export const expiry = (s: string) =>
	s === '' || /^([1-9][0-9]*(ms|s|m|h|d))+$/.test(s) ? null : 'banip.expiry_invalid';
/**
 * Log patterns (grep expressions, optionally after "first:" or "last:"):
 * printable text without backslash, quotes, dollar or backtick, which banIP
 * passes through several shell and awk layers.
 */
export const logterm = (s: string) =>
	/^[\x20-\x7e]{1,200}$/.test(s) && !/[\\"$`]/.test(s) ? null : 'banip.logterm_invalid';
