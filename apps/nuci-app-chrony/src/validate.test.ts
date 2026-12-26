// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { certificates, decimal, longest, maxSamples, source } from './validate';

const refused = (check: (v: string) => string | null, values: string[]) =>
	values.filter((v) => check(v) !== null);

describe('chrony settings', () => {
	it('takes names and addresses, nothing that adds a directive', () => {
		expect(
			refused(source, ['pool.ntp.org', '2001:db8::1', 'ntp.example.', '127.0.0.1']),
		).toEqual([]);
		const bad = [
			'',
			'bad server',
			'ntp;reboot',
			'ntp\nallow',
			'999.0.0.1',
			'a..b',
			'-bad.example',
			'::ffff:127.0.0.1',
		];
		expect(refused(source, bad)).toEqual(bad);
	});

	it('bounds numbers, samples and certificate paths', () => {
		expect(refused(decimal(1), ['', '8e-6', '.5', '1.'])).toEqual([]);
		expect(refused(decimal(1), ['1.1', '-1', '1 2', '1,5'])).toHaveLength(4);
		expect(refused(maxSamples, ['', '0', '1', '4', '64'])).toEqual([]);
		expect(refused(maxSamples, ['2', '3', '65'])).toHaveLength(3);
		expect(refused(certificates, ['', '/etc/chrony/trusted.pem'])).toEqual([]);
		expect(refused(certificates, ['trusted.pem', '/etc/../root/key', '/a b'])).toHaveLength(3);
	});

	it('compares the polling intervals with chrony’s defaults of 6 and 10', () => {
		expect(longest(() => '12')('')).toBe('chrony.err_longest');
		expect(longest(() => '12')('12')).toBeNull();
		expect(longest(() => '')('5')).toBe('chrony.err_longest');
		expect(longest(() => '')('')).toBeNull();
	});
});
