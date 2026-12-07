// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { positive, cpus, irq } from './validate';
describe('irqbalance fields', () => {
	it('matches native positive cache/interval limits', () => {
		expect(positive('1')).toBeNull();
		expect(positive('')).toBeNull();
		for (const value of ['0', '-1', '2147483648', '1;reboot'])
			expect(positive(value)).not.toBeNull();
	});
	it('validates online CPU IDs and bounded IRQ integers', () => {
		expect(cpus('0', [0, 1])).toBeNull();
		expect(cpus('0,0', [0, 1])).toBeNull();
		for (const value of ['0,1', '2', '0-1']) expect(cpus(value, [0, 1])).not.toBeNull();
		expect(irq('46')).toBeNull();
		expect(irq('-1')).not.toBeNull();
	});
});
