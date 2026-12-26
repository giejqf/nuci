// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { fieldOk, fields, nameOk, prefixOk, rule, type Kind } from './validate';

function check(kind: Kind, key: string, value: string, min = '', taken: string[] = []) {
	const f = fields[kind].find((x) => x.key === key)!;
	return rule(f, { minInterval: () => min, taken: (d) => taken.includes(d) })(value);
}

describe('BMX7 settings', () => {
	it('checks advertised IPv6 prefixes, device names and protocol table bounds', () => {
		expect(prefixOk('fd42:7::/64')).toBe(true);
		expect(prefixOk('192.0.2.0/24')).toBe(false);
		expect(prefixOk('fd42::/129')).toBe(false);
		expect(check('unicastHna', 'unicastHna', 'fd42:7::/64')).toBeNull();
		expect(check('unicastHna', 'unicastHna', '')).toBe('validate.required');
		expect(check('dev', 'dev', 'wlan0')).toBeNull();
		expect(check('dev', 'dev', 'wlan0', '', ['wlan0'])).toBe('bmx7.duplicate_device');
		expect(check('dev', 'dev', 'bad device')).toBe('bmx7.invalid_device');
		expect(check('dev', 'rateMax', '100000000')).toBeNull();
		for (const rate of ['100M', '71', '257698037761'])
			expect(check('dev', 'rateMax', rate)).toBe('bmx7.invalid_uint');
		expect(check('ipVersion', 'tableHnas', '171')).toBeNull();
		expect(check('ipVersion', 'tableHnas', '255')).toBe('bmx7.invalid_uint');
		expect(nameOk('mesh_1')).toBe(true);
		expect(nameOk('../mesh')).toBe(false);
	});
	it('uses native option bounds and rejects grammar injection and impossible intervals', () => {
		expect(check('bmx7', 'hostname', 'NuCI-node')).toBeNull();
		expect(check('bmx7', 'hostname', '')).toBeNull();
		expect(check('bmx7', 'hostname', 'bad name')).toBe('bmx7.invalid_hostname');
		expect(check('bmx7', 'ipAutoPrefix', 'fd70::/16')).toBeNull();
		expect(check('bmx7', 'ipAutoPrefix', 'fd70::/64')).toBe('bmx7.invalid_autoPrefix');
		expect(check('bmx7', 'txAvgInterval', '200', '1000')).toBe('bmx7.below_minimum');
		expect(check('bmx7', 'txAvgInterval', '', '1000')).toBe('bmx7.below_minimum');
		expect(check('bmx7', 'txAvgInterval', '1000', '1000')).toBeNull();
		for (const k of Object.keys(fields) as Kind[])
			for (const f of fields[k]) expect(fieldOk(f, '\ninvalid')).toBe(false);
	});
});
