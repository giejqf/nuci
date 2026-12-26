// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { check, ipValid, words } from './validate';

test('native filter syntax preserves bracketed IPv6, ranges and explicit wildcards', () => {
	for (const ip of [
		'*',
		'192.0.2.1',
		'192.0.2.0/24',
		'192.0.2.1-192.0.2.20',
		'[2001:db8::/64]',
		'[2001:db8::1-2001:db8::2]',
	])
		expect(ipValid(ip), ip).toBe(true);
	for (const ip of [
		'2001:db8::/64',
		'[2001:db8::/129]',
		'192.0.2.0/33',
		'999.1.1.1',
		'192.0.2.1/24/1',
		'192.0.2.1-',
	])
		expect(ipValid(ip), ip).toBe(false);
});

test('fields are checked by the rules the router applies before a start', () => {
	for (const [rule, v] of [
		['name', 'TFP_Default'],
		['tmpdir', '/tmp/nuci-dcwapd'],
		['source_port', '80-443'],
		['dest_port', '*'],
		['packet_size', '1500'],
		['mac', '02:CC:00:00:00:02'],
		['ssid', 'x'.repeat(32)],
		['interfaces', 'phy1-ap0'],
	] as const)
		expect(check(rule)(v), `${rule} ${v}`).toBeNull();
	for (const [rule, v] of [
		['name', 'a'.repeat(24)],
		['name', 'web-traffic'],
		['tmpdir', '/tmp/../etc'],
		['source_port', '443-80'],
		['dest_port', '65536'],
		['packet_size', '65536'],
		['mac', '02:cc:00:00:00'],
		['ssid', '字'.repeat(11)],
		['interfaces', 'eth0;reboot'],
		['bridge', 'a-bridge-name-too-long'],
	] as const)
		expect(check(rule)(v), `${rule} ${v}`).toBe(`dcwapd.err_${rule}`);
	expect(words(' filter0  filter1 ')).toEqual(['filter0', 'filter1']);
	expect(words(undefined)).toEqual([]);
});
