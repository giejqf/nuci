// SPDX-License-Identifier: Apache-2.0

export const SCOPES = ['', 'global', 'organization', 'site', 'admin', 'realm'] as const;
const NET_RE = /^[A-Za-z0-9_.-]{1,32}$/;

export function scopeOk(v: string): boolean {
	return (SCOPES as readonly string[]).includes(v.trim());
}

export function networkOk(v: string): boolean {
	return NET_RE.test(v.trim());
}

export function parseDownlinks(raw: string): string[] {
	return raw
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

export function downlinksOk(list: string[], uplink: string): boolean {
	if (list.length === 0) return false;
	return list.every((n) => networkOk(n) && n !== uplink.trim());
}
