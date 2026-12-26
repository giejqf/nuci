// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { dnsServer, leasetime } from './validate';

describe('dnsmasq settings', () => {
	it('accepts what dnsmasq accepts as a server', () => {
		for (const v of [
			'1.1.1.1',
			'2606:4700:4700::1111#53',
			'fe80::1@eth0',
			'/lan/192.168.1.2',
			'/example.org/example.com/10.0.0.1#5353',
			'/local/',
			'/internal.example.org/#',
		])
			expect(dnsServer(v), v).toBeNull();
		for (const v of [
			'',
			'1.2.3',
			'dns.example.org',
			'/lan/dns',
			'lan/1.1.1.1',
			'1.1.1.1 8.8.8.8',
		])
			expect(dnsServer(v), v).toBe('dhcp.server_invalid');
	});

	it('accepts lease times', () => {
		for (const v of ['', '12h', '3600', 'infinite']) expect(leasetime(v), v).toBeNull();
		for (const v of ['12 h', 'forever', '1y']) expect(leasetime(v), v).not.toBeNull();
	});
});
