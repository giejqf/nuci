// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	devices,
	downloadUrl,
	fileName,
	ipset,
	nftset,
	path,
	proxyUrl,
	size,
	speedCheck,
	spkiPin,
	upstream,
	word,
} from './validate';

describe('smartdns validators', () => {
	it('checks speed check modes and set names', () => {
		for (const v of ['', 'none', 'ping', 'ping,tcp:80,tcp-syn:443'])
			expect(speedCheck(v)).toBeNull();
		for (const v of ['tcp:', 'udp:53', 'tcp:70000', 'ping, tcp:80', 'none,ping'])
			expect(speedCheck(v)).toBe('app.smartdns.err.speedCheck');

		expect(ipset('#4:lan_set,other_set')).toBeNull();
		expect(ipset('#5:bad')).toBe('app.smartdns.err.ipset');

		for (const v of ['#4:inet#fw4#my_set', '#4:ip#t#s,#6:ip6#t#s6', '#4:-'])
			expect(nftset(v)).toBeNull();
		for (const v of ['inet#fw4#my_set', '#4:fw4#my_set', '#4:inet#fw4#a b'])
			expect(nftset(v)).toBe('app.smartdns.err.nftset');
	});

	it('checks upstream addresses by protocol', () => {
		for (const v of ['1.1.1.1', '2606:4700:4700::1111', 'dns.example', 'tls://dns.example:853'])
			expect(upstream('tls')(v)).toBeNull();
		// The init script would wrap "address:port" in brackets like an IPv6 address.
		for (const v of ['1.1.1.1:53', '1.1.1.1 -fallback'])
			expect(upstream('udp')(v)).toBe('app.smartdns.err.upstream');
		expect(upstream('https')('https://dns.example/dns-query')).toBeNull();
		expect(upstream('h3')('http://dns.example/dns-query')).toBe('app.smartdns.err.upstreamUrl');
	});

	it('keeps words, paths, names and URLs free of separators', () => {
		expect(proxyUrl('socks5://127.0.0.1:1080')).toBeNull();
		expect(proxyUrl('https://bad')).toBe('app.smartdns.err.proxy');
		expect(downloadUrl('https://example.com/list.txt')).toBeNull();
		expect(downloadUrl('file:///etc/passwd')).toBe('app.smartdns.err.url');
		expect(word('guest-1')).toBeNull();
		expect(word('a b')).toBe('app.smartdns.err.word');
		expect(devices('br-lan, wg0')).toBeNull();
		expect(devices('br-lan;id')).toBe('app.smartdns.err.devices');
		expect(spkiPin(btoa('x'.repeat(32)))).toBeNull();
		expect(spkiPin('abc')).toBe('app.smartdns.err.spki');
		expect(size('64K')).toBeNull();
		expect(size('64 K')).toBe('app.smartdns.err.size');
		expect(path('/etc/smartdns/domain-set/ads.list')).toBeNull();
		for (const v of ['ads.list', '/etc/../shadow', '/tmp/a b', '/etc/..'])
			expect(path(v)).toBe('app.smartdns.err.path');
		expect(fileName('ads.list')).toBeNull();
		for (const v of ['../x', 'a/b', '.hidden'])
			expect(fileName(v)).toBe('app.smartdns.err.fileName');
	});
});
