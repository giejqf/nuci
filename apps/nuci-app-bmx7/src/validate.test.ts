// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, prefixOk, nameOk, fields, fieldOk } from './validate';
describe('BMX7 configuration drafts', () => {
	it('checks advertised IPv6 prefixes, device names and protocol table bounds', () => {
		expect(prefixOk('fd42:7::/64')).toBe(true);
		expect(prefixOk('192.0.2.0/24')).toBe(false);
		expect(prefixOk('fd42::/129')).toBe(false);
		expect(validate('unicastHna', { unicastHna: 'fd42:7::/64' })).toBeNull();
		expect(validate('unicastHna', {})).toBe('unicastHna');
		expect(
			validate('dev', { dev: 'wlan0', rateMax: '100000000', channel: '0', linklayer: '1' }),
		).toBeNull();
		for (const rateMax of ['100M', '71', '257698037761'])
			expect(validate('dev', { dev: 'wlan0', rateMax })).toBe('rateMax');
		expect(validate('dev', { dev: 'bad device' })).toBe('dev');
		expect(
			validate('ipVersion', { ipVersion: '6', tableHnas: '171', tablePrefHnas: '171' }),
		).toBeNull();
		expect(validate('ipVersion', { ipVersion: '6', tableHnas: '255' })).toBe('tableHnas');
		expect(nameOk('mesh_1')).toBe(true);
		expect(nameOk('../mesh')).toBe(false);
	});
	it('uses native option bounds and rejects grammar injection and impossible intervals', () => {
		expect(
			validate('bmx7', {
				hostname: 'NuCI-node',
				jsonUpdateInterval: '1000',
				ipAutoPrefix: 'fd70::/16',
			}),
		).toBeNull();
		expect(validate('bmx7', { hostname: 'bad name' })).toBe('hostname');
		expect(validate('bmx7', { ipAutoPrefix: 'fd70::/64' })).toBe('ipAutoPrefix');
		expect(validate('bmx7', { txMinInterval: '1000', txAvgInterval: '200' })).toBe(
			'txAvgInterval',
		);
		for (const k of Object.keys(fields) as (keyof typeof fields)[])
			for (const f of fields[k]) expect(fieldOk(f, '\ninvalid')).toBe(false);
	});
});
