// SPDX-License-Identifier: Apache-2.0

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function validateIpv4(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	const m = IPV4_RE.exec(v);
	if (!m) return 'app.pppoe.err.ipv4';
	for (let i = 1; i <= 4; i++) {
		const n = Number(m[i]);
		if (!Number.isInteger(n) || n < 0 || n > 255) return 'app.pppoe.err.ipv4';
	}
	return null;
}

export function validateRange(raw: string, min: number, max: number): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.pppoe.err.range';
	const n = Number(v);
	if (!Number.isInteger(n) || n < min || n > max) return 'app.pppoe.err.range';
	return null;
}

export function validateUInt(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.pppoe.err.uint';
	return null;
}

export function validatePath(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!v.startsWith('/') || v.includes('..') || /[\0\r\n]/.test(v)) return 'app.pppoe.err.path';
	return null;
}
