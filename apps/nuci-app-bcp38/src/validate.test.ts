// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { network, normalize, validate } from './validate';
describe('BCP38 drafts', () => {
	it('canonicalizes IPv4 host bits and removes redundant intervals before staging', () => {
		expect(network('198.51.100.2/24')?.canonical).toBe('198.51.100.0/24');
		expect(network('0.0.0.0/0')).toEqual({ start: 0, end: 4294967295, canonical: '0.0.0.0/0' });
		expect(normalize(['10.2.1.1/16', '10.0.0.0/8', '10.0.0.0/8', '192.0.2.1'])).toEqual([
			'10.0.0.0/8',
			'192.0.2.1/32',
		]);
		for (const v of ['2001:db8::/32', '256.0.0.1', '192.0.2.1/33', '192.0.2.1\nflush ruleset'])
			expect(network(v)).toBeNull();
	});
	it('checks device, signed priority, list bounds and booleans', () => {
		const v = { enabled: '1', interface: 'eth0.2', detect_upstream: '1', priority: '-10' };
		expect(validate(v, ['192.0.2.0/24'], [])).toBeNull();
		expect(validate({ ...v, interface: 'bad device' }, [], [])).toBe('bcp38.invalid_device');
		expect(validate({ ...v, priority: '2147483648' }, [], [])).toBe('bcp38.invalid_priority');
		expect(validate({ ...v, enabled: 'yes' }, [], [])).toBe('bcp38.invalid');
		expect(
			validate(
				v,
				Array.from({ length: 257 }, () => '192.0.2.1'),
				[],
			),
		).toBe('bcp38.invalid_prefix');
	});
});
