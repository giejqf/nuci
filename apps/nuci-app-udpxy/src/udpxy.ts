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

export function isEnabled(sec: UciSection): boolean {
	return !flagOpt(sec, 'disabled', true);
}

export function validPort(port: string): boolean {
	if (!port.trim()) return true;
	if (!/^\d+$/.test(port.trim())) return false;
	const n = Number(port.trim());
	return n >= 1 && n <= 65535;
}

export function statusUrl(hostname: string, port: string): string {
	const p = /^\d+$/.test(port.trim()) ? port.trim() : '4022';
	const host = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
	return `http://${host}:${p}/status`;
}
