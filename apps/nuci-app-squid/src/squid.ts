// SPDX-License-Identifier: Apache-2.0

const SQUID_PATH_RE = /^\/etc\/squid\/[A-Za-z0-9._-]+$/;
const PORT_RE = /^\d{1,5}$/;
const ABS_DIR_RE = /^\/[^\0\r\n]*$/;

export function validateSquidFilePath(value: string): 'empty' | 'outside' | 'invalid' | null {
	const v = value.trim();
	if (!v) return 'empty';
	if (!v.startsWith('/etc/squid/')) return 'outside';
	if (v.includes('..') || !SQUID_PATH_RE.test(v)) return 'invalid';
	return null;
}

export function validatePort(value: string): 'invalid' | null {
	const v = value.trim();
	if (!v) return null;
	if (!PORT_RE.test(v)) return 'invalid';
	const n = Number(v);
	return n >= 1 && n <= 65535 ? null : 'invalid';
}

export function validateDirPath(value: string): 'invalid' | null {
	const v = value.trim();
	if (!v) return null;
	if (!ABS_DIR_RE.test(v) || v.includes('..')) return 'invalid';
	return null;
}
