// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { cacheSizeOk, configIdOk, forwarderListOk, forwarderOk } from './validate';

describe('nextdns validation', () => {
	it('validates configuration IDs and cache sizes', () => {
		expect(configIdOk('')).toBe(true);
		expect(configIdOk('abcdef')).toBe(true);
		expect(configIdOk('12A4f9')).toBe(true);
		expect(configIdOk('abcde')).toBe(false);
		expect(configIdOk('zzzzzz')).toBe(false);
		expect(cacheSizeOk('')).toBe(true);
		expect(cacheSizeOk('0')).toBe(true);
		expect(cacheSizeOk('10MB')).toBe(true);
		expect(cacheSizeOk('512kB')).toBe(true);
		expect(cacheSizeOk('bad')).toBe(false);
	});

	it('validates split-DNS forwarder entries', () => {
		expect(forwarderOk('lan.=192.168.1.1')).toBe(true);
		expect(forwarderOk('corp.example=10.0.2.2:15353')).toBe(true);
		expect(forwarderOk('ipv6.example=[fd00::1]:5353')).toBe(true);
		expect(forwarderOk('doh.example=https://dns.example/dns-query')).toBe(true);
		expect(forwarderOk('missing-equals')).toBe(false);
		expect(forwarderOk('bad.example=10.0.2.2:70000')).toBe(false);
		expect(forwarderListOk(['a.example=127.0.0.1:5353'])).toBe(true);
		expect(forwarderListOk(['invalid'])).toBe(false);
	});
});
