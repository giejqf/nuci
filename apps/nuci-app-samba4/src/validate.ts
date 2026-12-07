// SPDX-License-Identifier: Apache-2.0

const MASK_RE = /^[0-7]{4}$/;
const SHARE_NAME_RE = /^[^[\]<>\\/:*?"|;\r\n]+$/;

export function validateShareName(raw: string): string | null {
	const v = raw.trim();
	if (!v) return 'app.samba4.err.shareName';
	if (!SHARE_NAME_RE.test(v)) return 'app.samba4.err.shareName';
	return null;
}

export function validatePath(raw: string): string | null {
	const v = raw.trim();
	if (!v) return 'app.samba4.err.path';
	if (!v.startsWith('/') || v.includes('..') || /[\0\r\n]/.test(v)) return 'app.samba4.err.path';
	return null;
}

export function validateMask(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!MASK_RE.test(v)) return 'app.samba4.err.mask';
	return null;
}

export function validateUInt(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.samba4.err.uint';
	return null;
}
