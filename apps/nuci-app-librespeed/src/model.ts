// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';
import type { Entry, Metric } from './api';

export const INTERVALS = ['15m', '30m', '1h', '6h', '12h', '1d', '7d'];
export const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '0'];

function validUrl(v: string): boolean {
	try {
		const u = new URL(v);
		return (
			/^[!-~]+$/.test(v) &&
			['http:', 'https:'].includes(u.protocol) &&
			!!u.hostname &&
			!u.username &&
			!u.password
		);
	} catch {
		return false;
	}
}

/** The result page some servers offer, when it is a plain web address. */
export function safeShare(v: string | undefined): string | undefined {
	return v && validUrl(v) ? v : undefined;
}

export const serverId: Validator = (v) =>
	/^(auto|[0-9]{1,10})?$/.test(v) ? null : 'lspeed.err_server';

export const serverList: Validator = (v) =>
	v === '' || (v.length <= 2048 && validUrl(v)) ? null : 'lspeed.err_url';

/** A file by absolute path, without "." or ".." parts. */
export const filePath: Validator = (v) =>
	v === '' ||
	(/^(\/[^/]+)+$/.test(v) &&
		v.length <= 256 &&
		!/\p{Cc}/u.test(v) &&
		!v.split('/').some((part) => part === '.' || part === '..'))
		? null
		: 'lspeed.err_path';

/** The init script replaces other values by its default, so refuse them here. */
export const hours: Validator = (v) => {
	const [from, to = from, ...rest] = v.split('-');
	const hour = validators.integer(0, 23);
	return v === '' ||
		(rest.length === 0 && from && to && !hour(from) && !hour(to) && Number(from) <= Number(to))
		? null
		: 'lspeed.err_hours';
};

/** "1-5,0" as single days; '*' is every day, nothing stays nothing (also every day). */
export function parseDays(v: string): string[] {
	if (v === '*') return [...WEEKDAYS];
	const out = new Set<string>();
	for (const part of v.split(',')) {
		const m = /^([0-6])(?:-([0-6]))?$/.exec(part);
		if (m) for (let d = Number(m[1]); d <= Number(m[2] ?? m[1]); d++) out.add(String(d));
	}
	return WEEKDAYS.filter((d) => out.has(d));
}

export function joinDays(days: string[]): string | null {
	if (!days.length) return null;
	return days.length === WEEKDAYS.length ? '*' : [...days].sort().join(',');
}

export function statistics(
	rows: Entry[],
	metric: Metric,
): { min: number; avg: number; max: number } | null {
	const valid = rows.filter((r) => Number.isFinite(r[metric]) && r[metric]! >= 0);
	if (!valid.length) return null;
	return {
		min: Math.min(...valid.map((r) => r[`${metric}_min`] ?? r[metric]!)),
		avg: valid.reduce((sum, r) => sum + r[metric]!, 0) / valid.length,
		max: Math.max(...valid.map((r) => r[`${metric}_max`] ?? r[metric]!)),
	};
}

/** Change of the average as a fraction; null when the periods cannot be compared. */
export function comparison(
	current: Entry[],
	previous: Entry[],
	metric: Metric,
	sameResolution: boolean,
): number | null {
	const a = statistics(current, metric);
	const b = statistics(previous, metric);
	return sameResolution && a && b && b.avg > 0 ? (a.avg - b.avg) / b.avg : null;
}

export const entryTime = (entry: Entry): number => entry.epoch ?? entry.finished ?? 0;

export function filterHistory(rows: Entry[], server: string, iface: string): Entry[] {
	return rows
		.filter((r) => (!server || r.server?.name === server) && (!iface || r.interface === iface))
		.sort((a, b) => entryTime(a) - entryTime(b));
}
