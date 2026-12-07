// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	bindIpOk,
	devicePathOk,
	normalizeMdnsCmd,
	normalizeMdnsProduct,
	portIndexOk,
} from './validate';

describe('p910nd validators', () => {
	it('validates device paths, port indices and bind IPs', () => {
		expect(devicePathOk('/dev/usb/lp0')).toBe(true);
		expect(devicePathOk('/dev/../etc/passwd')).toBe(false);
		expect(portIndexOk('0')).toBe(true);
		expect(portIndexOk('9')).toBe(true);
		expect(portIndexOk('10')).toBe(false);
		expect(bindIpOk('')).toBe(true);
		expect(bindIpOk('127.0.0.1')).toBe(true);
		expect(bindIpOk('fd00::1')).toBe(true);
		expect(bindIpOk('999.0.0.1')).toBe(false);
	});

	it('normalizes mDNS product parentheses and IEEE1284 command list', () => {
		expect(normalizeMdnsProduct('LaserJet 2025')).toBe('(LaserJet 2025)');
		expect(normalizeMdnsProduct('(LaserJet 2025)')).toBe('(LaserJet 2025)');
		expect(normalizeMdnsProduct('()')).toBe('');
		expect(normalizeMdnsCmd('PS, PCL, PS, PDF')).toBe('PCL,PDF,PS');
	});
});
