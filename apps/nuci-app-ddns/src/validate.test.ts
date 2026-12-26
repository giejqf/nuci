// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { domain, interval, needs, url } from './validate';

const providers = [
	{ name: 'duckdns.org', ipv4: true, ipv6: true, needs: ['PASSWORD'] },
	{ name: 'dyndns.org', ipv4: true, ipv6: false, needs: ['USERNAME', 'PASSWORD'] },
];

describe('needs', () => {
	it('reads the placeholders of the chosen provider', () => {
		expect(needs(providers, 'duckdns.org', '', 'USERNAME')).toBe(false);
		expect(needs(providers, 'duckdns.org', '', 'PASSWORD')).toBe(true);
		expect(needs(providers, 'dyndns.org', '', 'USERNAME')).toBe(true);
		expect(needs(providers, 'gone.example', '', 'USERNAME')).toBe(false);
	});
	it('reads the placeholders of a custom URL', () => {
		expect(needs(providers, '', 'https://x/?u=[USERNAME]&ip=[IP]', 'USERNAME')).toBe(true);
		expect(needs(providers, '', 'https://x/?ip=[IP]', 'PASSWORD')).toBe(false);
	});
});

describe('validators', () => {
	it('accept what ddns-scripts accepts', () => {
		for (const v of [
			'',
			'home.example.com',
			'home@example.com',
			'*.example.com',
			'a_b.example',
		])
			expect(domain(v), v).toBeNull();
		for (const v of ['', 'http://[USERNAME]:[PASSWORD]@a.example/?h=[DOMAIN]&myip=[IP]'])
			expect(url(v), v).toBeNull();
		expect(interval(true)('5')).toBeNull();
		expect(interval(false)('1')).toBeNull();
	});
	it('refuse the rest', () => {
		for (const v of ['a b', 'x;reboot', '$(id)']) expect(domain(v), v).not.toBeNull();
		for (const v of ['ftp://a', 'example.com', 'http://a b', 'http://a"b'])
			expect(url(v), v).toBe('ddns.invalid_url');
		expect(interval(true)('1')).not.toBeNull();
	});
});
