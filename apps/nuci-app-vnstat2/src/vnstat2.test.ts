// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { formatBytes, formatPeriod, readInterfaces, validIface } from './vnstat2';

describe('vnstat2 helpers', () => {
	it('formats byte counters cleanly', () => {
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(1536)).toBe('1.50 KiB');
		expect(formatBytes(1024 * 1024 * 2)).toBe('2.00 MiB');
	});

	it('formats vnStat JSON period timestamps', () => {
		expect(formatPeriod({ date: { year: 2026, month: 4, day: 5 }, rx: 1, tx: 2 })).toBe(
			'2026-04-05',
		);
		expect(
			formatPeriod({
				date: { year: 2026, month: 4, day: 5 },
				time: { hour: 9, minute: 5 },
				rx: 1,
				tx: 2,
			}),
		).toBe('2026-04-05 09:05');
	});

	it('reads configured interfaces and validates names', () => {
		expect(
			readInterfaces({
				'.name': 'cfg01',
				'.type': 'vnstat',
				'.anonymous': true,
				interface: ['br-lan', 'eth0'],
			}),
		).toEqual(['br-lan', 'eth0']);
		expect(validIface('br-lan')).toBe(true);
		expect(validIface('../bad')).toBe(false);
	});
});
