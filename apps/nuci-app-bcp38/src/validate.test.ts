// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { entry, network, tooMany, withoutCovered } from './validate';

describe('bcp38 lists', () => {
	it('reads addresses and networks as ranges', () => {
		expect(network('198.51.100.2')).toEqual({
			start: 3325256706,
			end: 3325256706,
			hostBits: false,
		});
		expect(network('0.0.0.0/0')).toEqual({ start: 0, end: 4294967295, hostBits: false });
		expect(network('198.51.100.2/24')?.hostBits).toBe(true);
	});

	it('refuses what nftables would refuse or read differently', () => {
		for (const ok of ['10.0.0.0/8', '192.0.2.1', '0.0.0.0/0', '192.0.2.1/32'])
			expect(entry(ok)).toBeNull();
		expect(entry('192.168.1.5/16')).toBe('bcp38.host_bits');
		for (const bad of [
			'',
			'2001:db8::/32',
			'256.0.0.1',
			'010.0.0.0/8',
			'192.0.2.1/33',
			'192.0.2.1/',
			'192.0.2.1\n',
			'192.0.2.1\nflush ruleset',
			'lan',
		])
			expect(entry(bad)).toBe('bcp38.bad_network');
	});

	it('finds the entries that nftables would drop', () => {
		const list = ['10.1.0.0/16', '10.0.0.0/8', '192.0.2.1', '192.0.2.1/32', '172.16.0.0/12'];
		expect(withoutCovered(list)).toEqual(['10.0.0.0/8', '192.0.2.1', '172.16.0.0/12']);
		expect(withoutCovered(['10.0.0.0/9', '10.128.0.0/9'])).toHaveLength(2);
		expect(withoutCovered(['bad', '0.0.0.0/0'])).toEqual(['bad', '0.0.0.0/0']);
	});

	it('limits the length of a list', () => {
		expect(tooMany(Array.from({ length: 256 }, () => '192.0.2.1'))).toBe(false);
		expect(tooMany(Array.from({ length: 257 }, () => '192.0.2.1'))).toBe(true);
	});
});
