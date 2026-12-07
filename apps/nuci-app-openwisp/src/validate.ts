// SPDX-License-Identifier: Apache-2.0

const PATH_RE = /^\/[A-Za-z0-9._/+-]{1,255}$/;
const TAG_RE = /^[A-Za-z0-9._:/-]{1,64}$/;

export function urlOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	try {
		const u = new URL(s);
		return u.protocol === 'http:' || u.protocol === 'https:';
	} catch {
		return false;
	}
}

export function uintOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return /^\d{1,7}$/.test(s);
}

export function pathOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return PATH_RE.test(s) && !s.includes('..');
}

export function tagOk(v: string): boolean {
	return TAG_RE.test(v.trim());
}
