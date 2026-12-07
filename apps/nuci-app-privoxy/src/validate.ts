// SPDX-License-Identifier: Apache-2.0

const DIR_RE = /^\/[A-Za-z0-9._/+-]{1,255}$/;
const FILE_RE = /^[A-Za-z0-9._-]{1,128}$/;
const LISTEN_RE = /^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/;
const ACL_RE = /^[0-9a-fA-F.:/]+(\s+[0-9a-fA-F.:/]+)?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function dirPathOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	return DIR_RE.test(s) && !s.includes('..');
}

export function filenameOk(v: string, allowEmpty = false): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	return FILE_RE.test(s) && !s.includes('..');
}

export function listenAddrOk(v: string): boolean {
	const m = LISTEN_RE.exec(v.trim());
	if (!m) return false;
	const port = Number(m[2]);
	return port >= 1 && port <= 65535;
}

export function aclRuleOk(v: string): boolean {
	return ACL_RE.test(v.trim());
}

export function uintRangeOk(v: string, min: number, max: number, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	if (!/^\d{1,7}$/.test(s)) return false;
	const n = Number(s);
	return n >= min && n <= max;
}

export function emailOk(v: string): boolean {
	const s = v.trim();
	if (!s) return true;
	return EMAIL_RE.test(s);
}

export function forwardRuleOk(v: string): boolean {
	const parts = v.trim().split(/\s+/);
	return parts.length >= 2 && parts.length <= 4;
}
