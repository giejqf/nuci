// SPDX-License-Identifier: Apache-2.0

const IFACE_RE = /^[A-Za-z0-9_]{1,32}$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/\d{1,2})?$/;
const IPV6_RE = /^[0-9a-fA-F:]+(\/\d{1,3})?$/;
const PROTO_RE = /^[A-Za-z0-9_-]{1,16}$/;

export function ifaceNameOk(v: string): boolean {
	return IFACE_RE.test(v.trim());
}

export function positiveIntOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	if (!/^\d{1,9}$/.test(s)) return false;
	return Number(s) >= 1;
}

export function uintOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	return /^\d{1,12}$/.test(s);
}

export function hostIpOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	const m = IPV4_RE.exec(s);
	if (m) {
		const okOctets = [m[1], m[2], m[3], m[4]].every((o) => Number(o) <= 255);
		if (!okOctets) return false;
		if (m[5]) {
			const mask = Number(m[5].slice(1));
			return mask >= 0 && mask <= 32;
		}
		return true;
	}
	if (s.includes(':') && IPV6_RE.test(s)) {
		const [addr, mask] = s.split('/');
		if (!addr || addr.split('::').length > 2) return false;
		if (mask !== undefined) {
			const p = Number(mask);
			if (p < 0 || p > 128) return false;
		}
		return true;
	}
	return false;
}

export function protoOk(v: string): boolean {
	const s = v.trim();
	return !s || PROTO_RE.test(s);
}

export function portsListOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return s.split(',').every((item) => {
		const p = item.trim();
		if (!/^\d{1,5}$/.test(p)) return false;
		const n = Number(p);
		return n >= 1 && n <= 65535;
	});
}
