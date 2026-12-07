// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { fields, legacy, validate } from './validate';
const field = (key: string) => fields.find((f) => f.key === key)!;
test('native receiver fields enforce numeric, port, path and sample format bounds', () => {
	for (const [key, value] of [
		['gain', '-10'],
		['device_index', '00000001'],
		['lat', '52.2'],
		['lon', '-180'],
		['net_bind_address', '::1'],
		['net_ri_port', '30001,30011'],
		['net_ro_port', '0'],
		['ifile', '/mnt/ADS-B capture.iq'],
		['write_json', '/tmp/receiver'],
		['net_buffer', '7'],
		['iformat', 'SC16Q11'],
	])
		expect(validate(field(key!), value!)).toBeNull();
	for (const [key, value] of [
		['device_index', '--help'],
		['gain', '101'],
		['lat', '91'],
		['lon', '-181'],
		['net_bind_address', '999.1.1.1'],
		['net_ri_port', '0,30001'],
		['net_ri_port', '30001,030001'],
		['net_buffer', '8'],
		['net_ro_size', '1245'],
		['ifile', '/tmp/../etc/shadow'],
		['write_json', '/etc'],
		['write_json_every', '0.09'],
		['iformat', 'bad'],
	])
		expect(validate(field(key!), value!)).toBe('dump1090.invalid');
});
test('frontend settings and ucode settings use the same active fields and bounded native constants', () => {
	const source = readFileSync(
		new URL('../rpcd/lib/nuci/app/dump1090-fields.uc', import.meta.url),
		'utf8',
	);
	const match = source.match(/const fields=(.*);\n/)!;
	expect(JSON.parse(match[1]!)).toEqual(fields);
	expect(fields).toHaveLength(41);
	expect(legacy).toHaveLength(12);
	expect(new Set(fields.map((f) => f.key)).size).toBe(41);
});
