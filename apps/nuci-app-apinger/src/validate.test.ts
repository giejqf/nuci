// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { above, address, alarmName, sectionName, unusedAddress } from './validate';

describe('Apinger configuration', () => {
	it('requires literal IPs and safe names', () => {
		for (const s of ['10.0.2.2', '::1', '2001:db8::1', '::ffff:192.0.2.1'])
			expect(address(s)).toBeNull();
		for (const s of ['::::', 'example.net', '10.0.2.2/24', '256.1.1.1'])
			expect(address(s)).not.toBeNull();
		expect(sectionName('wan_6')).toBeNull();
		for (const s of ['../wan', '6wan', 'x'.repeat(33)])
			expect(sectionName(s)).toBe('apinger.invalid_name');
	});
	it('keeps the built-in alarm names and the threshold order', () => {
		expect(alarmName('custom')).toBeNull();
		expect(alarmName('down')).toBe('apinger.reserved_name');
		expect(above('5')('20')).toBeNull();
		expect(above('50')('20')).toBe('apinger.invalid_threshold');
		expect(above('20')('20')).toBe('apinger.invalid_threshold');
	});
	it('refuses a second target with the same address on one interface', () => {
		const targets = [
			{ '.name': 'a', address: '2001:DB8::1' },
			{ '.name': 'b', interface: 'wan', address: '' },
			{ '.name': 'c', interface: 'lan', address: '' },
		];
		expect(unusedAddress('b', targets)('2001:db8::1')).toBe('apinger.duplicate_address');
		expect(unusedAddress('c', targets)('2001:db8::1')).toBeNull();
		expect(unusedAddress('a', targets)('2001:db8::1')).toBeNull();
	});
});
