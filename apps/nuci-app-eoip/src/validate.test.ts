// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, conflicts } from './validate';
describe('EOIP native fields', () => {
	it('validates IPv4, canonical IDs and VLANs', () => {
		for (const [k, v] of [
			['name', '0'],
			['name', '9999999999'],
			['idtun', '65535'],
			['dst', '127.0.0.1'],
			['vlan', '4094'],
		])
			expect(validate(k!, v!)).toBeNull();
		for (const [k, v] of [
			['name', '01'],
			['idtun', '0'],
			['idtun', '65536'],
			['dst', '::1'],
			['vlan', '4095'],
		])
			expect(validate(k!, v!)).toBe('eoip.invalid');
	});
	it('finds duplicate enabled IDs, VLANs and Linux device-name overflows', () => {
		const a = { section: 'a', enabled: true, name: '1', id: '1', vlans: ['10'] };
		expect(conflicts([a])).toBe(false);
		expect(conflicts([a, { ...a, section: 'b', name: '2' }])).toBe(true);
		expect(conflicts([{ ...a, name: '123456', vlans: ['4094'] }])).toBe(true);
		expect(conflicts([{ ...a, vlans: ['1', '1'] }])).toBe(true);
		expect(conflicts([a, { ...a, enabled: false }])).toBe(false);
	});
});
