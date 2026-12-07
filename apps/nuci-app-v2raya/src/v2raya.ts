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

export function extractPort(address: string): string {
	const trimmed = address.trim();
	const idx = trimmed.lastIndexOf(':');
	if (idx < 0) return '2017';
	const p = trimmed.slice(idx + 1);
	if (!/^\d+$/.test(p)) return '2017';
	const n = Number(p);
	return n >= 1 && n <= 65535 ? p : '2017';
}

export function webUiUrl(hostname: string, address: string): string {
	const port = extractPort(address);
	const host = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
	return `http://${host}:${port}/`;
}
