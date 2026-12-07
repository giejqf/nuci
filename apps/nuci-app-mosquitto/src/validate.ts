// SPDX-License-Identifier: Apache-2.0

export const LOG_DESTS = ['stderr', 'stdout', 'syslog', 'topic', 'none'] as const;
export const PROTOCOLS = ['mqtt', 'websockets'] as const;
export const TLS_VERSIONS = ['tlsv1.1', 'tlsv1.2', 'tlsv1.3'] as const;
export const START_TYPES = ['automatic', 'lazy', 'once'] as const;

export function asFlag(v: unknown): '' | '0' | '1' {
	const s = typeof v === 'string' ? v.trim() : '';
	if (!s) return '';
	if (['1', 'yes', 'true', 'on', 'enabled'].includes(s)) return '1';
	if (['0', 'no', 'false', 'off', 'disabled'].includes(s)) return '0';
	return '';
}

export function asList(v: unknown): string[] {
	if (Array.isArray(v))
		return v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter((x) => x.length > 0);
	if (typeof v === 'string' && v.trim()) return v.trim().split(/\s+/);
	return [];
}

export function uintOk(v: string, min = 0, max = 2147483647): boolean {
	if (!v) return true;
	if (!/^(0|[1-9][0-9]{0,9})$/.test(v)) return false;
	const n = Number(v);
	return n >= min && n <= max;
}

export function hasControl(v: string): boolean {
	for (let i = 0; i < v.length; i++) {
		const c = v.charCodeAt(i);
		if (c < 0x20 || c === 0x7f) return true;
	}
	return false;
}

export function tokenOk(v: string, max = 128): boolean {
	if (!v) return true;
	return v.length <= max && !hasControl(v) && !/[\s"'`\\$;&|<>]/.test(v);
}

export function passwordOk(v: string): boolean {
	if (!v) return true;
	return v.length <= 256 && !hasControl(v);
}

export function pathOk(v: string, trailingSlash = false): boolean {
	if (!v) return true;
	if (v.length > 255 || !v.startsWith('/')) return false;
	if (trailingSlash && !v.endsWith('/')) return false;
	if (!/^\/[A-Za-z0-9_./+-]*$/.test(v)) return false;
	return !v.split('/').includes('..');
}

export function filenameOk(v: string): boolean {
	if (!v) return true;
	return v.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(v) && v !== '.' && v !== '..';
}

export function durationOk(v: string): boolean {
	if (!v) return true;
	return /^[1-9][0-9]{0,5}[hdwmy]$/.test(v);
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

export function addressOk(v: string): boolean {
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

export function topicOk(v: string): boolean {
	const s = v.trim();
	if (!s || s.length > 256 || hasControl(s)) return false;
	const parts = s.split(/\s+/);
	if (parts.length < 1 || parts.length > 5) return false;
	const dir = parts[1];
	const qos = parts[2];
	if (dir !== undefined && !['in', 'out', 'both'].includes(dir)) return false;
	if (qos !== undefined && !['0', '1', '2'].includes(qos)) return false;
	return true;
}

export function ciphersOk(v: string): boolean {
	if (!v) return true;
	return /^[A-Za-z0-9_.:@!+-]{1,256}$/.test(v);
}

export function pskOk(v: string): boolean {
	if (!v) return true;
	return v.length % 2 === 0 && /^[0-9A-Fa-f]{2,512}$/.test(v);
}

export interface ListenerDraft {
	bind_address: string;
	port: string;
	protocol: string;
	http_dir: string;
	use_username_as_clientid: string;
	cafile: string;
	capath: string;
	certfile: string;
	keyfile: string;
	tls_version: string;
	require_certificate: string;
	use_identity_as_username: string;
	crlfile: string;
	ciphers: string;
	psk_hint: string;
}

export function validateListener(d: ListenerDraft): string | null {
	if (!d.port || !uintOk(d.port, 1, 65535)) return 'port';
	if (d.bind_address && !hostOk(d.bind_address)) return 'bind_address';
	if (d.protocol && !PROTOCOLS.includes(d.protocol as (typeof PROTOCOLS)[number]))
		return 'protocol';
	if (!pathOk(d.http_dir)) return 'http_dir';
	for (const k of ['cafile', 'capath', 'certfile', 'keyfile', 'crlfile'] as const)
		if (!pathOk(d[k])) return k;
	if (d.tls_version && !TLS_VERSIONS.includes(d.tls_version as (typeof TLS_VERSIONS)[number]))
		return 'tls_version';
	if (!ciphersOk(d.ciphers)) return 'ciphers';
	if (!tokenOk(d.psk_hint, 128)) return 'psk_hint';
	return null;
}

export interface BridgeDraft {
	connection: string;
	address: string;
	topics: string[];
	cleansession: string;
	notifications: string;
	notification_topic: string;
	notifications_local_only: string;
	remote_clientid: string;
	local_clientid: string;
	keepalive_interval: string;
	start_type: string;
	restart_timeout: string;
	idle_timeout: string;
	threshold: string;
	try_private: string;
	remote_username: string;
	remote_password: string;
	identity: string;
	psk: string;
	tls_version: string;
	cafile: string;
	capath: string;
	certfile: string;
	keyfile: string;
}

export function validateBridge(d: BridgeDraft, existingNames: string[]): string | null {
	if (!/^[A-Za-z0-9_.-]{1,64}$/.test(d.connection)) return 'connection';
	if (existingNames.includes(d.connection)) return 'connection_duplicate';
	if (!addressOk(d.address)) return 'address';
	const cleanTopics = d.topics.map((x) => x.trim()).filter(Boolean);
	if (cleanTopics.length === 0 || cleanTopics.length > 64) return 'topic';
	if (cleanTopics.some((line) => !topicOk(line))) return 'topic';
	for (const k of [
		'notification_topic',
		'remote_clientid',
		'local_clientid',
		'remote_username',
		'identity',
	] as const)
		if (!tokenOk(d[k], 128)) return k;
	if (!passwordOk(d.remote_password)) return 'remote_password';
	if (!pskOk(d.psk)) return 'psk';
	if (Boolean(d.psk) !== Boolean(d.identity)) return d.psk ? 'identity' : 'psk';
	for (const k of ['keepalive_interval', 'restart_timeout', 'idle_timeout', 'threshold'] as const)
		if (!uintOk(d[k])) return k;
	if (d.start_type && !START_TYPES.includes(d.start_type as (typeof START_TYPES)[number]))
		return 'start_type';
	if (d.tls_version && !TLS_VERSIONS.includes(d.tls_version as (typeof TLS_VERSIONS)[number]))
		return 'tls_version';
	for (const k of ['cafile', 'capath', 'certfile', 'keyfile'] as const)
		if (!pathOk(d[k])) return k;
	return null;
}
