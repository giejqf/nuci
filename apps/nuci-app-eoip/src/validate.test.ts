// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { conflicts, destination, nextFree, suffix, tunnelId, vlanId, type Row } from './validate';

describe('EoIP native fields', () => {
	it('takes IPv4 destinations, canonical IDs and VLANs', () => {
		for (const v of ['0', '7', '9999999999']) expect(suffix([], [])(v), v).toBeNull();
		for (const v of ['', '01', '-1', '1a', '99999999999'])
			expect(suffix([], [])(v), v).toBe('eoip.name_invalid');
		expect(tunnelId([])('65535')).toBeNull();
		for (const v of ['', '0', '65536']) expect(tunnelId([])(v), v).toBe('eoip.id_invalid');
		expect(destination('127.0.0.1')).toBeNull();
		for (const v of ['', '::1', '300.1.1.1']) expect(destination(v), v).not.toBeNull();
		expect(vlanId('1', ['4094'])('4094')).toBeNull();
		for (const v of ['0', '4095', '010'])
			expect(vlanId('1', [])(v), v).toBe('eoip.vlan_invalid');
	});

	it('refuses names and IDs of other enabled tunnels and too long device names', () => {
		expect(suffix(['7'], [])('7')).toBe('eoip.name_taken');
		expect(tunnelId(['7'])('7')).toBe('eoip.id_taken');
		// zeoip12345.4094 fits into 15 characters, one digit more does not.
		expect(suffix([], ['4094'])('12345')).toBeNull();
		expect(suffix([], ['4094'])('123456')).toBe('eoip.name_too_long');
		expect(vlanId('123456', [])('4094')).toBe('eoip.vlan_too_long');
		expect(vlanId('1', ['5', '5'])('5')).toBe('eoip.vlan_invalid');
		expect(nextFree(['1', '2', '4'])).toBe('3');
	});

	it('finds what only shows across tunnels', () => {
		const a: Row = { section: 'a', enabled: true, name: '1', id: '1', vlans: ['10'] };
		const many = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
		expect(conflicts([a])).toBeNull();
		expect(conflicts([a, { ...a, section: 'b', name: '2' }])).toBe('eoip.duplicates');
		expect(conflicts([a, { ...a, section: 'b', enabled: false }])).toBeNull();
		expect(conflicts([{ ...a, name: '123456', vlans: ['4094'] }])).toBe('eoip.vlan_conflict');
		expect(conflicts([{ ...a, vlans: many(33) }])).toBe('eoip.too_many_vlans');
		expect(conflicts(many(17).map((n) => ({ ...a, name: n, id: n })))).toBe('eoip.too_many');
	});
});
