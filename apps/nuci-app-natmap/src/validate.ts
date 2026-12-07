// SPDX-License-Identifier: Apache-2.0

export const FAMILIES = ['', 'ipv4', 'ipv6'] as const;

export function hasControl(v: string): boolean {
	for (let i = 0; i < v.length; i++) {
		const c = v.charCodeAt(i);
		if (c < 0x20 || c === 0x7f) return true;
	}
	return false;
}

export function uintOk(v: string, min = 0, max = 2147483647): boolean {
	if (!v) return true;
	if (!/^(0|[1-9][0-9]{0,9})$/.test(v)) return false;
	const n = Number(v);
	return n >= min && n <= max;
}

export function ipv4Ok(v: string): boolean {
	const parts = v.split('.');
	if (parts.length !== 4) return false;
	return parts.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255);
}

export function ipv6Ok(v: string): boolean {
	if (!v.includes(':') || /[^0-9A-Fa-f:.]/.test(v)) return false;
	const halves = v.split('::');
	if (halves.length > 2) return false;
	const left = halves[0] ? halves[0].split(':') : [];
	const right = halves[1] ? halves[1].split(':') : [];
	const groups = [...left, ...right];
	if (groups.some((g) => !/^[0-9A-Fa-f]{1,4}$/.test(g))) return false;
	return halves.length === 2 ? groups.length < 8 : groups.length === 8;
}

export function hostOk(v: string): boolean {
	if (!v || v.length > 253) return false;
	if (ipv4Ok(v) || ipv6Ok(v)) return true;
	return /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(v);
}

export function serverOk(v: string): boolean {
	if (!v || v.length > 265 || hasControl(v) || /\s/.test(v)) return false;
	const bracket = /^\[([^\]]+)\](?::([0-9]+))?$/.exec(v);
	if (bracket) {
		const host = bracket[1];
		const port = bracket[2];
		if (!host || !ipv6Ok(host)) return false;
		return !port || uintOk(port, 1, 65535);
	}
	if (ipv6Ok(v)) return true;
	const idx = v.indexOf(':');
	if (idx >= 0) {
		if (v.indexOf(':', idx + 1) >= 0) return false;
		const host = v.slice(0, idx);
		const port = v.slice(idx + 1);
		return hostOk(host) && port.length > 0 && uintOk(port, 1, 65535);
	}
	return hostOk(v);
}

export function portOrRangeOk(v: string): boolean {
	if (!v) return false;
	const range = /^([0-9]+)-([0-9]+)$/.exec(v);
	if (range) {
		const a = range[1];
		const b = range[2];
		if (!a || !b || !uintOk(a, 1, 65535) || !uintOk(b, 1, 65535)) return false;
		return Number(a) <= Number(b);
	}
	return uintOk(v, 0, 65535);
}

export function fwmarkOk(v: string): boolean {
	if (!v) return true;
	if (/^0[xX][0-9A-Fa-f]{1,8}$/.test(v)) return true;
	if (/^0[0-7]{1,11}$/.test(v)) return Number.parseInt(v, 8) <= 0xffffffff;
	if (/^(0|[1-9][0-9]{0,9})$/.test(v)) return Number(v) <= 0xffffffff;
	return false;
}

export function pathOk(v: string): boolean {
	if (!v) return true;
	if (v.length > 255 || !v.startsWith('/') || hasControl(v)) return false;
	if (!/^\/[A-Za-z0-9_./+-]+$/.test(v)) return false;
	return !v.split('/').includes('..');
}

export function ifaceOk(v: string): boolean {
	if (!v) return true;
	return /^[A-Za-z0-9_.:-]{1,32}$/.test(v);
}

export function congestionOk(v: string): boolean {
	if (!v) return true;
	return /^[A-Za-z0-9_-]{1,32}$/.test(v);
}

export interface RuleDraft {
	enable: boolean;
	udp_mode: '0' | '1';
	family: string;
	interface: string;
	interval: string;
	stun_cycle: string;
	stun_server: string;
	http_server: string;
	fwmark: string;
	port: string;
	port_random: boolean;
	forward_mode: boolean;
	forward_target: string;
	forward_port: string;
	forward_timeout: string;
	forward_congestion: string;
	notify_script: string;
	log_stdout: boolean;
	log_stderr: boolean;
}

export function validateRule(d: RuleDraft): string | null {
	if (!FAMILIES.includes(d.family as (typeof FAMILIES)[number])) return 'family';
	if (!ifaceOk(d.interface)) return 'interface';
	if (!uintOk(d.interval, 1, 86400)) return 'interval';
	if (d.udp_mode === '1' && !uintOk(d.stun_cycle, 0, 86400)) return 'stun_cycle';
	if (!serverOk(d.stun_server)) return 'stun_server';
	if (d.udp_mode === '0') {
		if (!serverOk(d.http_server)) return 'http_server';
	} else if (d.http_server && !serverOk(d.http_server)) {
		return 'http_server';
	}
	if (!fwmarkOk(d.fwmark)) return 'fwmark';
	if (!portOrRangeOk(d.port)) return 'port';
	if (d.forward_mode) {
		if (!hostOk(d.forward_target)) return 'forward_target';
		if (!d.forward_port || !uintOk(d.forward_port, 0, 65535)) return 'forward_port';
		if (!uintOk(d.forward_timeout, 1, 86400)) return 'forward_timeout';
		if (d.udp_mode === '0' && !congestionOk(d.forward_congestion)) return 'forward_congestion';
	}
	if (!pathOk(d.notify_script)) return 'notify_script';
	return null;
}
