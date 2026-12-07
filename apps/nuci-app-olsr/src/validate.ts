// SPDX-License-Identifier: Apache-2.0

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;
const PATH_RE = /^\/[A-Za-z0-9._/+-]{1,255}$/;

export function ipv4Ok(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	const m = IPV4_RE.exec(s);
	if (!m) return false;
	return [m[1], m[2], m[3], m[4]].every((o) => Number(o) <= 255);
}

export function ipv6Ok(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	if (!s.includes(':') || !IPV6_RE.test(s)) return false;
	if (s.split('::').length > 2) return false;
	const groups = s.split(':').filter((g) => g.length > 0);
	return groups.length <= 8 && groups.every((g) => g.length <= 4);
}

export function prefixOk(v: string): boolean {
	const s = v.trim();
	if (!/^\d{1,3}$/.test(s)) return false;
	const n = Number(s);
	return n >= 0 && n <= 128;
}

export function portOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	if (!/^\d{1,5}$/.test(s)) return false;
	const n = Number(s);
	return n >= 1 && n <= 65535;
}

export function ufloatOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	return /^\d+(\.\d+)?$/.test(s);
}

export function uintRangeOk(v: string, min: number, max: number, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	if (!/^\d+$/.test(s)) return false;
	const n = Number(s);
	return n >= min && n <= max;
}

export function speedPairOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return /^\d+\s+\d+$/.test(s);
}

export function pathOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return PATH_RE.test(s) && !s.includes('..');
}

export function formatEtx(cost?: number): string {
	if (cost == null || cost <= 0 || cost >= 4194304) return '∞';
	return (cost / 1024).toFixed(2);
}

export function etxBadge(cost?: number): string {
	if (cost == null || cost <= 0 || cost >= 4194304) return 'badge-error';
	const etx = cost / 1024;
	if (etx < 2) return 'badge-success';
	if (etx < 4) return 'badge-warning';
	return 'badge-error';
}
