// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { domainList, domains, endpoint, hostOrIp, proxyName, stateKind, subdomain } from './frpc';

describe('frpc settings', () => {
	it('accepts names, hosts and domains that frp takes', () => {
		for (const v of ['', 'web', 'a.b_c-1']) expect(proxyName(v)).toBeNull();
		for (const v of ['', '10.0.0.1', '2001:db8::1', 'frp.example.org'])
			expect(hostOrIp(v)).toBeNull();
		for (const v of ['', 'a.example.org', 'a.example.org, *.b.example.org'])
			expect(domainList(v)).toBeNull();
		for (const v of ['', 'home', 'my-home1']) expect(subdomain(v)).toBeNull();
	});
	it('refuses values that would break the generated configuration', () => {
		for (const v of ['a b', 'x]', 'a\nb']) expect(proxyName(v)).not.toBeNull();
		for (const v of ['a b', 'x;y', '10.0.0.1:80']) expect(hostOrIp(v)).not.toBeNull();
		for (const v of ['a.example.org,', 'a b', '*']) expect(domainList(v)).not.toBeNull();
		for (const v of ['a.b', '-a', 'a_b']) expect(subdomain(v)).not.toBeNull();
	});
	it('writes IPv6 addresses in brackets before the port', () => {
		expect(endpoint('fd00::1', '445')).toBe('[fd00::1]:445');
		expect(endpoint('192.168.1.2', '')).toBe('192.168.1.2:—');
	});
	it('shows where a web proxy answers', () => {
		expect(domains('a.example.org,b.example.org', 'home')).toBe(
			'a.example.org, b.example.org, home',
		);
		expect(domains('', '')).toBe('—');
	});
	it('marks failed proxies', () => {
		expect(['running', 'start error', 'check failed', 'new'].map(stateKind)).toEqual([
			'success',
			'error',
			'error',
			'neutral',
		]);
	});
});
