// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { commonName, country, listener, subjectPart } from './validate';

describe('uhttpd settings', () => {
	it('takes listeners as uhttpd does', () => {
		for (const v of ['80', '0.0.0.0:80', '192.168.1.1:8443', '[::]:443', '[fd00::1]:80'])
			expect(listener(v), v).toBeNull();
		for (const v of [
			'0',
			'99999',
			'256.1.1.1:80',
			'192.168.1.1',
			'router:80',
			'::1:80',
			'[x]:80',
		])
			expect(listener(v), v).toBe('uhttpd.listener_invalid');
	});

	it('keeps separators out of the certificate subject', () => {
		for (const v of ['Müller GmbH', 'New York', '']) expect(subjectPart(v), v).toBeNull();
		for (const v of ['a/CN=b', 'Foo, Inc', 'a;b', 'a=b'])
			expect(subjectPart(v), v).toBe('uhttpd.subject_invalid');
		expect(country('DE')).toBeNull();
		for (const v of ['de', 'Germany']) expect(country(v), v).toBe('uhttpd.country_invalid');
		expect(commonName('router.lan')).toBeNull();
		expect(commonName('my router')).toBe('uhttpd.cn_invalid');
	});
});
