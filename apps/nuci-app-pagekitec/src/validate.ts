// SPDX-License-Identifier: Apache-2.0

const KITE_RE =
	/^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function kitenameOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return KITE_RE.test(s);
}

export function wsPortOk(v: string): boolean {
	const s = v.trim();
	if (!s || s === '0') return true;
	if (!/^\d{1,5}$/.test(s)) return false;
	const n = Number(s);
	return n >= 1 && n <= 65535;
}
