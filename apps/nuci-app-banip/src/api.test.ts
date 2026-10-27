// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { allowflag, expiry, ifname, logterm, validLine, validNet } from './api';

// Mirrors the ucode tests (rpcd/test/banip.test.uc): the browser and the router agree.
describe('validNet', () => {
	it('accepts addresses and networks', () => {
		for (const n of ['1.2.3.4', '10.0.0.0/8', '2001:db8::/32', '::/0', '::1', '1::8'])
			expect(validNet(n), n).toBe(true);
	});
	it('rejects everything else', () => {
		for (const n of [
			'',
			'1.2.3',
			'1.2.3.256',
			'01.2.3.4',
			'1.2.3.4/33',
			'::/129',
			'1.2.3.4/',
			':::',
			'1::2::3',
			'a.b.c.d',
		])
			expect(validNet(n), n).toBe(false);
	});
});

describe('validLine', () => {
	it('accepts blank lines, comments and entries with a comment', () => {
		for (const l of [
			'',
			'   ',
			'# comment',
			'203.0.113.7',
			'203.0.113.7   # why',
			'2001:db8::/32 # v6',
			'aa:bb:cc:dd:ee:ff',
			'aa:bb:cc:dd:ee:ff 192.0.2.9 # laptop',
			'bad.example.org',
			"# it's $(fine)",
		])
			expect(validLine(l), l).toBe(true);
	});
	it('rejects anything banIP would not read as an entry', () => {
		for (const l of [
			'203.0.113.7 extra',
			'203.0.113.256',
			'not-an-address',
			'203.0.113.7;reboot',
			'$(id)',
			'aa:bb:cc:dd:ee:ff bad',
			'203.0.113.7\r',
			`# ${'x'.repeat(300)}`,
		])
			expect(validLine(l), l).toBe(false);
	});
});

describe('field validators', () => {
	it('interface names', () => {
		expect(ifname('wan6')).toBeNull();
		expect(ifname('a b')).not.toBeNull();
		expect(ifname('x;y')).not.toBeNull();
	});
	it('allowed protocol and ports', () => {
		expect(allowflag('tcp 80 443-445')).toBeNull();
		expect(allowflag('')).toBeNull();
		expect(allowflag('icmp 1')).not.toBeNull();
		expect(allowflag('tcp 80; reboot')).not.toBeNull();
	});
	it('expiry', () => {
		expect(expiry('1d')).toBeNull();
		expect(expiry('1h30m')).toBeNull();
		expect(expiry('0d')).not.toBeNull();
		expect(expiry('1 day')).not.toBeNull();
	});
	it('log patterns avoid shell metacharacters', () => {
		expect(logterm('Exit before auth from')).toBeNull();
		expect(logterm('failed login: .*')).toBeNull();
		for (const bad of ['a$b', 'a`b', 'a"b', 'a\\b', ''])
			expect(logterm(bad), bad).not.toBeNull();
	});
});
