// SPDX-License-Identifier: Apache-2.0

const SHELL_META = /[;&|$`(){}[\]<>'"\\!]/;
const CIDR4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;
const HOSTPORT_RE = /^[A-Za-z0-9.-]+(?::(\d{1,5}))?$/;

export function validatePort(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.rustdesk.err.port';
	const n = Number(v);
	if (!Number.isInteger(n) || n < 1 || n > 65535) return 'app.rustdesk.err.port';
	return null;
}

export function validateUInt(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.rustdesk.err.uint';
	return null;
}

export function validateKey(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (/[^A-Za-z0-9+/=]/.test(v)) return 'app.rustdesk.err.key';
	return null;
}

export function validateUrl(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (SHELL_META.test(v) || !/^https?:\/\//.test(v)) return 'app.rustdesk.err.url';
	return null;
}

export function validateCidr4(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	const m = CIDR4_RE.exec(v);
	if (!m) return 'app.rustdesk.err.cidr4';
	for (let i = 1; i <= 4; i++) {
		const oct = Number(m[i]);
		if (oct < 0 || oct > 255) return 'app.rustdesk.err.cidr4';
	}
	const prefix = Number(m[5]);
	if (prefix < 0 || prefix > 32) return 'app.rustdesk.err.cidr4';
	return null;
}

export function validateHostEntry(raw: string): string | null {
	const v = raw.trim();
	if (!v) return 'app.rustdesk.err.host';
	const m = HOSTPORT_RE.exec(v);
	if (!m) return 'app.rustdesk.err.host';
	if (m[1]) {
		const p = Number(m[1]);
		if (p < 1 || p > 65535) return 'app.rustdesk.err.host';
	}
	return null;
}
