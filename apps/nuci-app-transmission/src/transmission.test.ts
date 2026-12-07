// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { isTrueFlag, validatePort, validateUint } from './transmission';

describe('transmission helpers', () => {
	it('parses transmission true/false and 1/0 UCI flags', () => {
		expect(isTrueFlag('true')).toBe(true);
		expect(isTrueFlag('1')).toBe(true);
		expect(isTrueFlag('false')).toBe(false);
		expect(isTrueFlag('0')).toBe(false);
		expect(isTrueFlag(undefined)).toBe(false);
	});

	it('validates ports and unsigned integers', () => {
		expect(validatePort('9091')).toBe(true);
		expect(validatePort('0')).toBe(false);
		expect(validatePort('70000')).toBe(false);
		expect(validateUint('100')).toBe(true);
		expect(validateUint('-5')).toBe(false);
	});
});
