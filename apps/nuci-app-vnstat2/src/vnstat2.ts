// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';
import type { VnstatTrafficEntry } from './api';

/** Lists of `nuci.vnstat2 traffic`. */
export const PERIODS = ['fiveminute', 'hour', 'day', 'month', 'year', 'top'] as const;
export type Period = (typeof PERIODS)[number];

/** vnstati's graphs, by its option letter. */
export const GRAPHS = ['s', '5', 'h', 'd', 'm', 'y', 't'] as const;
export type Graph = (typeof GRAPHS)[number];

export const ifaceName: Validator = (v) =>
	v === '' || /^[a-zA-Z0-9._:@][a-zA-Z0-9._:@-]{0,31}$/.test(v)
		? null
		: 'app.vnstat2.invalid_iface';

const FORMATS: Record<Period, Intl.DateTimeFormatOptions> = {
	fiveminute: { dateStyle: 'medium', timeStyle: 'short' },
	hour: { dateStyle: 'medium', timeStyle: 'short' },
	day: { dateStyle: 'medium' },
	month: { year: 'numeric', month: 'long' },
	year: { year: 'numeric' },
	top: { dateStyle: 'medium' },
};

/** The start of an entry, in the router's time as vnStat recorded it. */
export function formatPeriod(entry: VnstatTrafficEntry, period: Period, locale: string): string {
	const { date, time } = entry;
	return new Intl.DateTimeFormat(locale, { ...FORMATS[period], timeZone: 'UTC' }).format(
		Date.UTC(
			date.year,
			(date.month ?? 1) - 1,
			date.day ?? 1,
			time?.hour ?? 0,
			time?.minute ?? 0,
		),
	);
}
