// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { readDays, validSectionName, validTime } from './wifischedule';

describe('wifischedule helpers', () => {
	it('validates HH:MM time values', () => {
		expect(validTime('06:00')).toBe(true);
		expect(validTime('23:59')).toBe(true);
		expect(validTime('24:00')).toBe(false);
		expect(validTime('12:60')).toBe(false);
		expect(validTime('bad')).toBe(false);
	});

	it('parses space-separated daysofweek and validates section names', () => {
		expect(
			readDays({
				'.name': 'Businesshours',
				'.type': 'entry',
				'.anonymous': false,
				daysofweek: 'Monday Tuesday Friday',
			}),
		).toEqual(['Monday', 'Tuesday', 'Friday']);
		expect(validSectionName('Weekend_1')).toBe(true);
		expect(validSectionName('bad-name!')).toBe(false);
	});
});
