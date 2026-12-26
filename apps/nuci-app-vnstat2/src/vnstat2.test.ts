// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { formatPeriod, ifaceName } from './vnstat2';

const entry = (date: { year: number; month?: number; day?: number }, hour?: number) => ({
	date,
	...(hour === undefined ? {} : { time: { hour, minute: 5 } }),
	rx: 1,
	tx: 2,
});

describe('vnstat2 helpers', () => {
	it('shows the time vnStat recorded, whatever the browser time zone', () => {
		expect(formatPeriod(entry({ year: 2026, month: 4, day: 5 }), 'day', 'en')).toBe(
			'Apr 5, 2026',
		);
		expect(formatPeriod(entry({ year: 2026, month: 4, day: 5 }, 9), 'hour', 'de')).toBe(
			'05.04.2026, 09:05',
		);
		expect(formatPeriod(entry({ year: 2026, month: 4 }), 'month', 'en')).toBe('April 2026');
		expect(formatPeriod(entry({ year: 2026 }), 'year', 'en')).toBe('2026');
	});

	it('accepts interface names and nothing vnstat reads as an option', () => {
		for (const ok of ['', 'br-lan', 'eth0.2', 'wg0']) expect(ifaceName(ok)).toBeNull();
		for (const bad of ['../bad', '--config', 'a b', 'a\nb'])
			expect(ifaceName(bad)).toBe('app.vnstat2.invalid_iface');
	});
});
