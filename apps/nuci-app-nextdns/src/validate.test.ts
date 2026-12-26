// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { cacheSize, forwarder, listen, logLines, profileId, profileRule, ttl } from './validate';

describe('nextdns validation', () => {
	it('checks profile IDs, sizes and times', () => {
		for (const v of ['', 'abcdef', '12A4f9']) expect(profileId(v)).toBeNull();
		for (const v of ['abcde', 'zzzzzz']) expect(profileId(v)).toBe('nextdns.err_config');
		for (const v of ['', '0', '10MB', '512kB', '1048576']) expect(cacheSize(v)).toBeNull();
		for (const v of ['bad', '10 MB', '10mb', '0MB'])
			expect(cacheSize(v)).toBe('nextdns.err_cache_size');
		for (const v of ['', '0', '5s', '1h30m']) expect(ttl(v)).toBeNull();
		for (const v of ['5', 'soon', '5 s']) expect(ttl(v)).toBe('nextdns.err_ttl');
	});

	it('takes profiles for networks, addresses and MAC addresses only', () => {
		for (const v of [
			'10.0.3.0/24=abcdef',
			'2001:db8::/64=abcdef',
			'192.168.1.20=abcdef',
			'da:c8:6d:b6:93:78=fedcba',
		])
			expect(profileRule(v)).toBeNull();
		// NextDNS would use these for everybody.
		for (const v of [
			'eth0=abcdef',
			'=abcdef',
			'abcdef',
			'10.0.3.0/24=',
			'10.0.3.0/24=a=abcdef',
		])
			expect(profileRule(v)).toBe('nextdns.err_profile');
	});

	it('checks forwarders', () => {
		for (const v of [
			'lan.=192.168.1.1',
			'corp.example=10.0.2.2:15353',
			'corp.example=10.0.2.2,10.0.2.3:5353',
			'ipv6.example=[fd00::1]:5353',
			'ipv6.example=fd00::1',
			'doh.example=https://dns.example/dns-query?x=1',
			'https://dns.example/dns-query#192.0.2.1',
			'9.9.9.9',
		])
			expect(forwarder(v)).toBeNull();
		for (const v of [
			'',
			'corp.example=',
			'corp.example=dns.example',
			'bad.example=10.0.2.2:70000',
			'bad.example=10.0.2.2, 10.0.2.3',
			'bad domain=10.0.2.2',
			'bad.example=http://dns.example',
			'https://dns.example/dns-query#host',
		])
			expect(forwarder(v)).toBe('nextdns.err_forwarder');
	});

	it('checks the address to answer on', () => {
		for (const v of ['127.0.0.1:5353', 'localhost:53', ':5353', '[fd00::1]:5353'])
			expect(listen(v)).toBeNull();
		for (const v of [
			'',
			'5353',
			'192.168.1.1',
			'fd00::1:5353',
			'192.168.1.1:70000',
			'lan:5353',
		])
			expect(listen(v)).toBe('nextdns.err_listen');
	});

	it('reads system log lines', () => {
		const line = 'Fri Dec 25 04:14:53 2026 daemon.warn nextdns[5970]: Query a: b';
		const [a, b, c] = logLines([line, line, 'something else']);
		expect(a).toMatchObject({ time: 'Dec 25 04:14:53', level: 4, msg: 'Query a: b' });
		expect(a!.key).not.toBe(b!.key);
		expect(c).toMatchObject({ level: 6, msg: 'something else' });
	});
});
