// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';

export function strOpt(sec: UciSection, key: string, fallback = ''): string {
	const v = sec[key];
	return typeof v === 'string' ? v : fallback;
}

export function flagOpt(sec: UciSection, key: string, fallback = false): boolean {
	const v = sec[key];
	if (typeof v !== 'string') return fallback;
	return v === '1' || v === 'true' || v === 'yes';
}

export function listStr(sec: UciSection, key: string): string {
	const v = sec[key];
	if (Array.isArray(v)) return v.join(' ');
	return typeof v === 'string' ? v : '';
}

export function splitTokens(text: string): string[] {
	return text
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function validDuration(value: string): boolean {
	if (!value.trim()) return true;
	return /^\d+[smhd]?$/.test(value.trim());
}
