// SPDX-License-Identifier: Apache-2.0

const UCI_NAME_RE = /^[A-Za-z0-9_]+$/;
const KEY_NAME_RE = /^[A-Za-z][A-Za-z0-9._-]{0,47}$/;
const PORT_RE = /^\d{1,5}$/;

export function validateServerId(raw: string): 'empty' | 'invalid' | null {
	const v = raw.trim();
	if (!v) return 'empty';
	return UCI_NAME_RE.test(v) ? null : 'invalid';
}

export function validateKeyName(raw: string): 'empty' | 'invalid' | null {
	const v = raw.trim();
	if (!v) return 'empty';
	if (v.includes('..') || !KEY_NAME_RE.test(v)) return 'invalid';
	return null;
}

export function validatePort(raw: string, optional = false): 'invalid' | null {
	const v = raw.trim();
	if (!v) return optional ? null : 'invalid';
	if (!PORT_RE.test(v)) return 'invalid';
	const n = Number(v);
	return n >= 1 && n <= 65535 ? null : 'invalid';
}
