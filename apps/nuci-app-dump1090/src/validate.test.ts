// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { fields, groups, leftovers, legacy, overlaps, validate } from './validate';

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
		['gain', 'auto'],
		['lat', '91'],
		['lon', '-181'],
		['net_bind_address', '999.1.1.1'],
		['net_ri_port', '0,30001'],
		['net_ri_port', '30001,030001'],
		['net_ri_port', '30001\n30002'],
		['net_buffer', '8'],
		['net_ro_size', '1245'],
		['ifile', '/tmp/../etc/shadow'],
		['ifile', '/tmp/a\nb'],
		['write_json', '/etc'],
		['write_json_every', '0.09'],
		['iformat', 'bad'],
	])
		expect(validate(field(key!), value!)).not.toBeNull();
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
});

test('every field has exactly one place in the dialog', () => {
	expect(Object.values(groups).flat().sort()).toEqual(fields.map((f) => f.key).sort());
});

test('report directories of receivers must not overlap', () => {
	expect(overlaps('/tmp/a', ['/tmp/b', '/tmp/ab'])).toBe(false);
	expect(overlaps('/tmp/a/', ['/tmp/a'])).toBe(true);
	expect(overlaps('/tmp/a/b', ['/tmp/a'])).toBe(true);
	expect(overlaps('/tmp/a', ['/tmp/a/b'])).toBe(true);
	expect(overlaps('', [''])).toBe(false);
});

test('only options somebody has set count as leftovers', () => {
	expect(leftovers({ html_dir: '/usr/share/dump1090', dcfilter: '0', gain: '10' })).toEqual([]);
	expect(leftovers({ html_dir: '/www/adsb', aggressive: '1' })).toEqual([
		'html_dir',
		'aggressive',
	]);
});
