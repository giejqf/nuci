// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { domainName, email, profile, server } from './validate';

describe('acme settings', () => {
	it('takes full domain names, wildcards only with DNS validation', () => {
		const http = domainName(() => false);
		const dns = domainName(() => true);
		expect(http('router.example.com')).toBeNull();
		expect(http('*.example.com')).toBe('acme.wildcard_dns');
		expect(dns('*.example.com')).toBeNull();
		for (const bad of [
			'router',
			'Router.example.com',
			'-a.example.com',
			'a..b',
			'a b.c',
			'*.*.a',
		])
			expect(dns(bad), bad).toBe('acme.domain_invalid');
	});

	it('checks the account address, the CA and the profile', () => {
		expect(email('admin@example.com')).toBeNull();
		expect(email('admin@example')).toBe('acme.email_invalid');
		expect(server('zerossl')).toBeNull();
		expect(server('https://ca.example/dir')).toBeNull();
		expect(server('http://ca.example/dir')).toBe('acme.server_invalid');
		expect(profile('shortlived')).toBeNull();
		expect(profile('a b')).toBe('acme.profile_invalid');
	});
});
