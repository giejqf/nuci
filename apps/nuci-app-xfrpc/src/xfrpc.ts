// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';

export const PROXY_TYPES = ['tcp', 'http', 'https', 'socks5', 'iod'] as const;
export type XfrpcProxyType = (typeof PROXY_TYPES)[number];

export function strOpt(sec: UciSection | undefined, key: string, fallback = ''): string {
	const v = sec?.[key];
	return typeof v === 'string' ? v : fallback;
}

export function flagOpt(sec: UciSection | undefined, key: string, fallback = false): boolean {
	const v = sec?.[key];
	if (typeof v !== 'string') return fallback;
	return v === '1' || v === 'true' || v === 'yes';
}

export function validProxyName(name: string): boolean {
	const t = name.trim();
	if (t === 'common') return false;
	return /^[a-zA-Z0-9_]{1,48}$/.test(t);
}

export function validPort(port: string): boolean {
	if (!port.trim()) return true;
	if (!/^\d+$/.test(port.trim())) return false;
	const n = Number(port.trim());
	return n >= 0 && n <= 65535;
}
