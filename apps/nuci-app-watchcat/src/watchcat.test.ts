// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { listStr, splitTokens, validDuration } from './watchcat';

describe('watchcat helpers', () => {
	it('validates watchcat duration tokens', () => {
		expect(validDuration('6h')).toBe(true);
		expect(validDuration('30s')).toBe(true);
		expect(validDuration('120')).toBe(true);
		expect(validDuration('7d')).toBe(true);
		expect(validDuration('5w')).toBe(false);
		expect(validDuration('abc')).toBe(false);
	});

	it('parses ping host lists', () => {
		expect(
			listStr(
				{
					'.name': 'cfg01',
					'.type': 'watchcat',
					'.anonymous': true,
					pinghosts: ['8.8.8.8', '1.1.1.1'],
				},
				'pinghosts',
			),
		).toBe('8.8.8.8 1.1.1.1');
		expect(splitTokens('127.0.0.1, 1.1.1.1')).toEqual(['127.0.0.1', '1.1.1.1']);
	});
});
