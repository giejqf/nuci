// SPDX-License-Identifier: Apache-2.0

const PORT_RE = /^\d{1,5}$/;
const UINT_RE = /^\d+$/;

export function isTrueFlag(val: unknown): boolean {
	return val === true || val === 'true' || val === '1' || val === 1;
}

export function validatePort(raw: string): boolean {
	const v = raw.trim();
	if (!v) return true;
	if (!PORT_RE.test(v)) return false;
	const n = Number(v);
	return n >= 1 && n <= 65535;
}

export function validateUint(raw: string): boolean {
	const v = raw.trim();
	return v === '' || UINT_RE.test(v);
}
