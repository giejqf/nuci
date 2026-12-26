// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { bits, mask, toMask } from './validate';

describe('native switch LED masks', () => {
	it('supports full u32 ports and byte speeds with explicit hex/decimal semantics', () => {
		expect(mask('0xffffffff', 4294967295)).toBe(4294967295);
		expect(mask('0xff', 255)).toBe(255);
		for (const v of ['010', '-1', '4294967296', '0x100000000', '1;reboot'])
			expect(mask(v, 4294967295)).toBeNull();
	});
	it('converts between masks and ports, including the highest one', () => {
		expect(bits('0x80000001', 32)).toEqual(['0', '31']);
		expect(toMask(['0', '31'])).toBe('0x80000001');
		expect(bits('30', 32)).toEqual(['1', '2', '3', '4']);
		expect(toMask([])).toBe('0x0');
		expect(bits('0xff', 4)).toEqual(['0', '1', '2', '3']);
		expect(bits('010', 32)).toEqual([]);
	});
});
