// SPDX-License-Identifier: Apache-2.0

const LED_NAME_RE = /^[A-Za-z0-9_]+$/;
const DEV_PATH_RE = /^\/dev\/[A-Za-z0-9._/-]+$/;

export function validatePort(raw: string): string | null {
	const v = raw.trim();
	if (!v || !/^\d+$/.test(v)) return 'app.ser2net.err.port';
	const n = Number(v);
	if (!Number.isInteger(n) || n < 1 || n > 65535) return 'app.ser2net.err.port';
	return null;
}

export function validateUInt(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.ser2net.err.uint';
	return null;
}

export function validateDevice(raw: string): string | null {
	const v = raw.trim();
	if (!v || v.includes('..') || !DEV_PATH_RE.test(v)) return 'app.ser2net.err.device';
	return null;
}

export function validateLedName(raw: string, existing: string[]): string | null {
	const v = raw.trim();
	if (!v || !LED_NAME_RE.test(v)) return 'app.ser2net.err.ledName';
	if (existing.includes(v)) return 'app.ser2net.err.ledDuplicate';
	return null;
}
