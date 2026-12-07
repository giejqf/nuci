// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';

export const LOG_ON_SUCCESS = ['PID', 'HOST', 'USERID', 'EXIT', 'DURATION', 'TRAFFIC'] as const;
export const LOG_ON_FAILURE = ['HOST', 'USERID', 'ATTEMPT'] as const;

export function strOpt(sec: UciSection, key: string, fallback = ''): string {
	const v = sec[key];
	return typeof v === 'string' ? v : fallback;
}

export function listArr(sec: UciSection, key: string): string[] {
	const v = sec[key];
	if (Array.isArray(v)) return v.map((x) => String(x)).filter(Boolean);
	if (typeof v === 'string' && v.trim()) return v.trim().split(/\s+/);
	return [];
}

export function splitTokens(text: string): string[] {
	return text
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function isServiceEnabled(sec: UciSection): boolean {
	return strOpt(sec, 'disable', 'no') !== 'yes';
}

export function validServiceName(name: string): boolean {
	return /^[A-Za-z0-9_-]{1,48}$/.test(name.trim());
}

export function validPort(port: string): boolean {
	if (!port.trim()) return true;
	if (!/^\d+$/.test(port.trim())) return false;
	const n = Number(port.trim());
	return n >= 1 && n <= 65535;
}
