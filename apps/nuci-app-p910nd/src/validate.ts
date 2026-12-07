// SPDX-License-Identifier: Apache-2.0

const DEV_RE = /^\/[A-Za-z0-9._/+-]{1,255}$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;

export function devicePathOk(v: string): boolean {
	const s = v.trim();
	return DEV_RE.test(s) && !s.includes('..');
}

export function portIndexOk(v: string): boolean {
	return /^[0-9]$/.test(v.trim());
}

export function bindIpOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	const m = IPV4_RE.exec(s);
	if (m) return [m[1], m[2], m[3], m[4]].every((o) => Number(o) <= 255);
	if (s.includes(':') && IPV6_RE.test(s) && s.split('::').length <= 2) {
		const groups = s.split(':').filter((g) => g.length > 0);
		return groups.length <= 8 && groups.every((g) => g.length <= 4);
	}
	return false;
}

export function normalizeMdnsProduct(v: string): string {
	const s = v.trim();
	if (!s || s === '()') return '';
	const wrapped = `${s.startsWith('(') ? '' : '('}${s}${s.endsWith(')') ? '' : ')'}`;
	return wrapped === '()' ? '' : wrapped;
}

export function normalizeMdnsCmd(v: string): string {
	const parts = v
		.split(',')
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
	const unique: string[] = [];
	for (const p of parts) {
		if (!unique.includes(p)) unique.push(p);
	}
	unique.sort();
	return unique.join(',');
}
