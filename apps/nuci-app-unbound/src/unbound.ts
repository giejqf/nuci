// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';

export function strOpt(sec: UciSection | undefined, key: string, fallback = ''): string {
	const v = sec?.[key];
	return typeof v === 'string' ? v : fallback;
}

export function flagOpt(sec: UciSection | undefined, key: string, fallback = false): boolean {
	const v = sec?.[key];
	if (typeof v !== 'string') return fallback;
	return v === '1' || v === 'true' || v === 'yes';
}

export function listStr(sec: UciSection | undefined, key: string): string {
	const v = sec?.[key];
	if (Array.isArray(v)) return v.join(' ');
	return typeof v === 'string' ? v : '';
}

export function splitTokens(text: string): string[] {
	return text
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function validSectionName(name: string): boolean {
	return /^[a-zA-Z0-9_]{1,48}$/.test(name.trim());
}

export function validPort(port: string): boolean {
	if (!port.trim()) return true;
	if (!/^\d+$/.test(port.trim())) return false;
	const n = Number(port.trim());
	return n >= 1 && n <= 65535;
}
