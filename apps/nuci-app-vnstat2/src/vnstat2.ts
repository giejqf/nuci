// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';
import type { VnstatTrafficEntry } from './api';

export function readInterfaces(sec: UciSection | undefined): string[] {
	const v = sec?.interface;
	if (Array.isArray(v)) return v.map((x) => String(x)).filter(Boolean);
	if (typeof v === 'string' && v.trim()) return v.trim().split(/\s+/);
	return [];
}

export function validIface(name: string): boolean {
	return /^[a-zA-Z0-9._:@-]{1,32}$/.test(name.trim());
}

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
	const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
	let val = bytes;
	let i = 0;
	while (val >= 1024 && i < units.length - 1) {
		val /= 1024;
		i++;
	}
	return i === 0 ? `${Math.round(val)} B` : `${val.toFixed(2)} ${units[i]}`;
}

export function formatPeriod(entry: VnstatTrafficEntry): string {
	const d = entry.date;
	const tm = entry.time;
	if (!d?.year) return '-';
	const parts = [String(d.year)];
	if (typeof d.month === 'number') parts.push(String(d.month).padStart(2, '0'));
	if (typeof d.day === 'number') parts.push(String(d.day).padStart(2, '0'));
	let out = parts.join('-');
	if (tm && typeof tm.hour === 'number') {
		const mm = typeof tm.minute === 'number' ? String(tm.minute).padStart(2, '0') : '00';
		out += ` ${String(tm.hour).padStart(2, '0')}:${mm}`;
	}
	return out;
}
