// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { hostIpOk, ifaceNameOk, portsListOk, positiveIntOk, protoOk, uintOk } from './validate';

describe('qos validators', () => {
	it('validates interfaces, bandwidth speeds and byte thresholds', () => {
		expect(ifaceNameOk('wan')).toBe(true);
		expect(ifaceNameOk('bad iface')).toBe(false);
		expect(positiveIntOk('1024')).toBe(true);
		expect(positiveIntOk('0')).toBe(false);
		expect(uintOk('500000')).toBe(true);
		expect(uintOk('-5')).toBe(false);
	});

	it('validates host IPs, protocols and comma-separated ports', () => {
		expect(hostIpOk('')).toBe(true);
		expect(hostIpOk('192.168.1.10')).toBe(true);
		expect(hostIpOk('192.168.1.0/24')).toBe(true);
		expect(hostIpOk('2001:db8::/64')).toBe(true);
		expect(hostIpOk('999.1.1.1')).toBe(false);
		expect(protoOk('tcp')).toBe(true);
		expect(protoOk('bad proto')).toBe(false);
		expect(portsListOk('22, 53, 443')).toBe(true);
		expect(portsListOk('22,70000')).toBe(false);
	});
});
