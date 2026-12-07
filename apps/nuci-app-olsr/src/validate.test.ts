// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	etxBadge,
	formatEtx,
	ipv4Ok,
	ipv6Ok,
	pathOk,
	portOk,
	prefixOk,
	speedPairOk,
	ufloatOk,
	uintRangeOk,
} from './validate';

describe('olsr validators', () => {
	it('validates addresses, ports, numbers, speed pairs and paths', () => {
		expect(ipv4Ok('192.168.1.1', false)).toBe(true);
		expect(ipv4Ok('300.1.1.1', false)).toBe(false);
		expect(ipv6Ok('2001:db8::1', false)).toBe(true);
		expect(ipv6Ok('bad', false)).toBe(false);
		expect(prefixOk('64')).toBe(true);
		expect(prefixOk('129')).toBe(false);
		expect(portOk('9090')).toBe(true);
		expect(portOk('0')).toBe(false);
		expect(ufloatOk('0.05')).toBe(true);
		expect(ufloatOk('-1')).toBe(false);
		expect(uintRangeOk('3', 0, 7)).toBe(true);
		expect(uintRangeOk('9', 0, 7)).toBe(false);
		expect(speedPairOk('128 1024')).toBe(true);
		expect(speedPairOk('128')).toBe(false);
		expect(pathOk('/etc/olsrd.conf')).toBe(true);
		expect(pathOk('/etc/../shadow')).toBe(false);
	});

	it('formats ETX costs and badges', () => {
		expect(formatEtx(1024)).toBe('1.00');
		expect(formatEtx(4194304)).toBe('∞');
		expect(etxBadge(1500)).toBe('badge-success');
		expect(etxBadge(3000)).toBe('badge-warning');
		expect(etxBadge(4194304)).toBe('badge-error');
	});
});
