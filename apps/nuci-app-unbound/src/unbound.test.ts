// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	counters,
	domainName,
	fitsRequest,
	interfaceName,
	listenPort,
	localDomain,
	parseLog,
	rateLimit,
	zoneServer,
	zoneUrl,
} from './unbound';

describe('unbound validators', () => {
	it('accepts only the ports and rates the init script uses', () => {
		for (const v of ['', '53', '1024', '1053', '10240']) expect(listenPort(v)).toBeNull();
		for (const v of ['0', '54', '1023', '10241', '53535', '5353x', '-1'])
			expect(listenPort(v)).toBe('app.unbound.invalid_port');
		for (const v of ['', '0', '11', '99999']) expect(rateLimit(v)).toBeNull();
		for (const v of ['1', '10', '100000', 'x']) expect(rateLimit(v)).not.toBeNull();
	});

	it('checks domains, servers, URLs and interfaces', () => {
		for (const v of ['.', 'lan', 'arpa.', '_dmarc.example.com', 'a'.repeat(63) + '.example'])
			expect(domainName(v)).toBeNull();
		for (const v of ['..', 'a..b', '-a.b', 'a b', 'a"b', 'a'.repeat(64)])
			expect(domainName(v)).not.toBeNull();
		expect(localDomain('lan')).toBeNull();
		expect(localDomain('lan.')).not.toBeNull();
		for (const v of [
			'1.1.1.1',
			'1.1.1.1@853#cloudflare-dns.com',
			'2606:4700:4700::1111',
			'2606:4700:4700::1111@853',
			'dns.example.net@5353',
			'lax.xfr.dns.icann.org',
		])
			expect(zoneServer(v)).toBeNull();
		for (const v of [
			'',
			'1.1.1.256',
			'1.1.1.1:53',
			'1.1.1.1@0',
			'1.1.1.1@99999',
			':::1',
			'a b',
		])
			expect(zoneServer(v)).not.toBeNull();
		for (const v of ['', 'https://www.internic.net/domain/', 'http://192.0.2.1:8080/'])
			expect(zoneUrl(v)).toBeNull();
		for (const v of [
			'https://example.com',
			'https://example.com/zone',
			'ftp://a/',
			'http://a/"/',
		])
			expect(zoneUrl(v)).not.toBeNull();
		expect(interfaceName('wan6')).toBeNull();
		expect(interfaceName('a b')).not.toBeNull();
	});
});

describe('unbound reports', () => {
	it('counts the JSON form of a file against the request limit', () => {
		expect(fitsRequest('x'.repeat(64000))).toBe(true);
		expect(fitsRequest('\n'.repeat(40000))).toBe(false);
	});

	it('reads log lines with the severity of the daemon', () => {
		const lines = parseLog(
			[
				'Fri Dec 25 04:13:06 2026 daemon.info unbound: [71:0] info: start of service',
				'Fri Dec 25 04:13:07 2026 daemon.err unbound: [71:0] error: can’t bind socket',
				'Fri Dec 25 04:13:07 2026 user.notice unbound: default protocol configuration',
				'garbage',
			].join('\n'),
		);
		expect(lines.map((l) => l.level)).toEqual([6, 3, 5, 6]);
		expect(lines[0]).toMatchObject({ time: 'Dec 25 04:13:06', msg: 'start of service' });
		expect(lines[3]!.msg).toBe('garbage');
	});

	it('takes the headline figures out of the counters', () => {
		expect(counters('')).toBeNull();
		expect(
			counters(
				'total.num.queries=40\ntotal.num.cachehits=10\ntotal.recursion.time.avg=0.05\n' +
					'time.up=12.5\nmem.cache.rrset=66072\nmem.cache.message=66072\n',
			),
		).toEqual({ queries: 40, hits: 10, recursion: 0.05, uptime: 12.5, cache: 132144 });
	});
});
