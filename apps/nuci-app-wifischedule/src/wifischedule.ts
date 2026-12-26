// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';
import type { Validator } from '@nuci/ui';

export const DAYS_OF_WEEK = [
	'Monday',
	'Tuesday',
	'Wednesday',
	'Thursday',
	'Friday',
	'Saturday',
	'Sunday',
] as const;

export function readDays(sec: UciSection | undefined): string[] {
	const v = sec?.daysofweek;
	if (Array.isArray(v)) return v.map((x) => String(x)).filter(Boolean);
	if (typeof v === 'string' && v.trim()) return v.trim().split(/\s+/);
	return [];
}

/** The script cuts the hours and minutes out by position, so "6:00" would break the cron entry. */
export const time: Validator = (v) =>
	/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v) ? null : 'app.wifischedule.invalid_time';

export const mac: Validator = (v) =>
	/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(v) ? null : 'app.wifischedule.invalid_mac';

export const modules: Validator = (v) =>
	/^[A-Za-z0-9_-]+( [A-Za-z0-9_-]+)*$/.test(v) ? null : 'app.wifischedule.invalid_modules';

/** Off before on: the off time belongs to the same weekday, not to the next one. */
export const endsNextDay = (on: string, off: string): boolean =>
	time(on) === null && time(off) === null && off < on;
