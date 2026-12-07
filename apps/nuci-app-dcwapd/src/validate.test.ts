// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, ipValid } from './validate';
test('native filter syntax preserves bracketed IPv6, ranges and explicit wildcards', () => {
	for (const ip of [
		'*',
		'192.0.2.1',
		'192.0.2.0/24',
		'192.0.2.1-192.0.2.20',
		'[2001:db8::/64]',
		'[2001:db8::1-2001:db8::2]',
	])
		expect(ipValid(ip)).toBe(true);
	for (const ip of [
		'2001:db8::/64',
		'[2001:db8::/129]',
		'192.0.2.0/33',
		'999.1.1.1',
		'192.0.2.1/24/1',
	])
		expect(ipValid(ip)).toBe(false);
	for (const [k, v] of [
		['tmpdir', '/tmp/nuci-dcwapd'],
		['source_port', '80-443'],
		['protocol', 'udp6'],
		['filters', 'filter0 filter1'],
	])
		expect(validate(k!, v!)).toBeNull();
	for (const [k, v] of [
		['tmpdir', '/tmp/../etc'],
		['source_port', '443-80'],
		['protocol', 'icmp'],
		['packet_size', '65536'],
		['interfaces', 'eth0;reboot'],
		['ssid', '字'.repeat(11)],
		['filters', Array(11).fill('filter0').join(' ')],
	])
		expect(validate(k!, v!)).not.toBeNull();
});
