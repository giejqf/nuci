// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';

export const DEFAULT_CERT_PATH = '/etc/weechat/tls/relay.pem';

export function strOpt(sec: UciSection | undefined, key: string, fallback = ''): string {
	const v = sec?.[key];
	return typeof v === 'string' ? v : fallback;
}

export function flagOpt(sec: UciSection | undefined, key: string, fallback = false): boolean {
	const v = sec?.[key];
	if (typeof v !== 'string') return fallback;
	return v === '1' || v === 'true' || v === 'yes';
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

export function isManagedCertPath(path: string): boolean {
	const p = path.trim() || DEFAULT_CERT_PATH;
	return /^\/etc\/weechat\/tls\/[A-Za-z0-9._-]+\.pem$/.test(p) && !p.includes('..');
}
