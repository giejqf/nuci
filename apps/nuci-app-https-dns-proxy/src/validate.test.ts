// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { PROVIDERS, providerOf } from './providers';
import { absolutePath, bootstrapList, httpsUrl } from './validate';

describe('https-dns-proxy fields', () => {
	it('accepts every preset as it is', () => {
		for (const p of PROVIDERS) {
			expect(httpsUrl(p.url), p.id).toBeNull();
			expect(bootstrapList(p.bootstrap), p.id).toBeNull();
			expect(providerOf(`${p.url}/`)?.id).toBe(p.id);
		}
	});

	it('takes bootstrap servers with and without a port', () => {
		expect(bootstrapList('9.9.9.9, 9.9.9.9:9953,[2620:fe::9]:9953,2620:fe::9')).toBeNull();
		for (const v of ['dns.example', '1.1.1.1,', '1.1.1.1:0', '[2620:fe::9]', '1.1.1.256'])
			expect(bootstrapList(v), v).toBe('doh.bootstrap_invalid');
	});

	it('wants an https URL and an absolute path without white space', () => {
		for (const v of ['http://dns.example/', 'https:///x', 'https://a b/'])
			expect(httpsUrl(v), v).toBe('doh.url_invalid');
		expect(absolutePath('/etc/ssl/ca.pem')).toBeNull();
		expect(absolutePath('ca.pem')).toBe('doh.path_invalid');
	});
});
