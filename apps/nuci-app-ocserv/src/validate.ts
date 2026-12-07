// SPDX-License-Identifier: Apache-2.0

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;
const DOMAIN_RE =
	/^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const USER_RE = /^[A-Za-z0-9._-]{1,64}$/;
const GROUP_RE = /^(\*|[A-Za-z0-9._-]{1,64})$/;
const PATH_RE = /^\/[A-Za-z0-9._/+-]{1,255}$/;

export function portOk(v: string, allowEmpty = false): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	if (!/^\d{1,5}$/.test(s)) return false;
	const n = Number(s);
	return n >= 1 && n <= 65535;
}

export function uintOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	if (!/^\d{1,9}$/.test(s)) return false;
	return Number(s) >= 0;
}

export function ipv4Ok(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	const m = IPV4_RE.exec(s);
	if (!m) return false;
	return [m[1], m[2], m[3], m[4]].every((oct) => Number(oct) <= 255);
}

export function ipv6AddrOk(v: string): boolean {
	const s = v.trim();
	if (!s || !s.includes(':') || !IPV6_RE.test(s)) return false;
	const parts = s.split('::');
	if (parts.length > 2) return false;
	const groups = s.split(':').filter((g) => g.length > 0);
	if (groups.length > 8) return false;
	return groups.every((g) => g.length <= 4);
}

export function ipv6CidrOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	const slash = s.indexOf('/');
	if (slash < 0) return false;
	const addr = s.slice(0, slash);
	const prefix = s.slice(slash + 1);
	if (!/^\d{1,3}$/.test(prefix)) return false;
	const p = Number(prefix);
	return p >= 1 && p <= 128 && ipv6AddrOk(addr);
}

export function ipOk(v: string): boolean {
	const s = v.trim();
	return ipv4Ok(s, false) || ipv6AddrOk(s);
}

export function routeMaskOk(v: string): boolean {
	const s = v.trim();
	if (!s) return false;
	if (ipv4Ok(s, false)) return true;
	if (/^\d{1,3}$/.test(s)) {
		const n = Number(s);
		return n >= 0 && n <= 128;
	}
	return false;
}

export function domainOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return DOMAIN_RE.test(s);
}

export function pathOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return PATH_RE.test(s) && !s.includes('..');
}

export function usernameOk(v: string): boolean {
	return USER_RE.test(v.trim());
}

export function groupOk(v: string): boolean {
	const s = v.trim();
	return !s || GROUP_RE.test(s);
}

export function passwordInputOk(v: string): boolean {
	return v.length > 0 && v.length <= 128 && !/[\0\r\n]/.test(v);
}

export function isCryptHash(v: string): boolean {
	return /^\$[0-9a-zA-Z]+\$/.test(v.trim());
}
