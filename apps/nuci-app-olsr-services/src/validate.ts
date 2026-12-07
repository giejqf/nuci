// SPDX-License-Identifier: Apache-2.0

const SAFE_URL_RE = /^https?:\/\/[^\s"'<>]+$/i;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;

export function safeHttpUrl(raw: string): string | null {
	const s = raw.trim();
	if (!SAFE_URL_RE.test(s)) return null;
	try {
		const u = new URL(s);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
		return u.toString();
	} catch {
		return null;
	}
}

export function sourceStatusUrl(source: string, proto: 'ipv4' | 'ipv6'): string | null {
	const s = source.trim();
	if (!s) return null;
	if (proto === 'ipv6') {
		if (!s.includes(':') || !IPV6_RE.test(s)) return null;
		return `http://[${s}]/`;
	}
	const m = IPV4_RE.exec(s);
	if (!m) return null;
	if (![m[1], m[2], m[3], m[4]].every((o) => Number(o) <= 255)) return null;
	return `http://${s}/`;
}
