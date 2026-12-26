// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { addCatalog } from '@nuci/i18n';
import en from './en.json';
import { intIn, logLines, matchText, portList, sectionName } from './api';

addCatalog('en', en);

describe('mwan3 validators', () => {
	it('names fit an iptables chain and a netifd interface', () => {
		for (const ok of ['wan', 'a', 'wan_m1_w3', 'a23456789012345'])
			expect(sectionName(ok), ok).toBeNull();
		for (const bad of ['', 'a234567890123456', 'wan-b', 'a b', 'wan\n', 'ä'])
			expect(sectionName(bad), bad).toBe('mwan3.name_invalid');
	});

	it('numbers name their limits', () => {
		const v = intIn(1, 100);
		for (const ok of ['', '1', '100']) expect(v(ok), ok).toBeNull();
		for (const bad of ['0', '101', '-1', '1.5', ' 1', '1\n', '0x10'])
			expect(v(bad), bad).toBe('Enter a whole number from 1 to 100.');
	});

	it('port lists follow iptables multiport', () => {
		for (const ok of ['', '80', '80,443', '1000:2000,22', '65535'])
			expect(portList(ok), ok).toBeNull();
		for (const bad of ['0', '65536', '80-90', '90:80', '80,', ',80', 'http', '80 443'])
			expect(portList(bad), bad).toBe('mwan3.ports_invalid');
		// multiport takes 15 ports, and a range counts as two
		expect(portList(Array(15).fill('80').join())).toBeNull();
		expect(portList(Array(16).fill('80').join())).toBe('mwan3.ports_invalid');
		expect(portList(Array(8).fill('80:90').join())).toBe('mwan3.ports_invalid');
	});
});

describe('mwan3 texts', () => {
	it('describes what a rule matches', () => {
		const rule = (o: Record<string, string>) => matchText((k) => o[k] ?? '');
		expect(rule({})).toBe('any → any');
		expect(rule({ proto: 'tcp', dest_ip: '203.0.113.0/24', dest_port: '443' })).toBe(
			'tcp any → 203.0.113.0/24:443',
		);
		expect(
			rule({ proto: 'udp', src_iface: 'lan', dest_ip: '2001:db8::/32', dest_port: '53' }),
		).toBe('udp lan any → [2001:db8::/32]:53');
		// mwan3 ignores ports of other protocols
		expect(rule({ proto: 'icmp', dest_port: '53' })).toBe('icmp any → any');
	});

	it('maps syslog levels', () => {
		const line = { time: 'Tue Oct 27 00:46:19 2026', source: 'mwan3track', text: 'x' };
		expect(
			logLines([
				{ ...line, level: 'warn' },
				{ ...line, level: 'odd' },
			]),
		).toEqual([
			{ key: 0, time: 'Oct 27 00:46:19', level: 4, source: 'mwan3track', msg: 'x' },
			{ key: 1, time: 'Oct 27 00:46:19', level: 6, source: 'mwan3track', msg: 'x' },
		]);
	});
});
