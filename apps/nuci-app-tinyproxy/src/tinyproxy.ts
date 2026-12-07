// SPDX-License-Identifier: Apache-2.0

const PORT_RE = /^\d{1,5}$/;
const VIA_RE = /^(?:socks[45]\s+)?[A-Za-z0-9._:-]+:\d{1,5}$/;

export function validatePort(raw: string): boolean {
	const v = raw.trim();
	if (!v) return true;
	if (!PORT_RE.test(v)) return false;
	const n = Number(v);
	return n >= 1 && n <= 65535;
}

export function validateUpstreamVia(raw: string): boolean {
	const v = raw.trim();
	return v === '' || VIA_RE.test(v);
}

export function parseList(raw: string): string[] {
	return raw
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function formatList(val: unknown): string {
	if (Array.isArray(val)) return val.map(String).join(', ');
	if (typeof val === 'string') return val;
	return '';
}
