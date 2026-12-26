// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { devicePath, freePort, ieeeCommands, ieeeProduct } from './validate';

describe('p910nd validators', () => {
	it('accepts absolute device paths the init script passes on unchanged', () => {
		for (const ok of ['', '/dev/usb/lp0', '/dev/lp0', '/dev/usb/by-id/usb-HP_LaserJet-if00'])
			expect(devicePath(ok), ok).toBeNull();
		for (const bad of ['dev/lp0', '/dev/../etc/passwd', '/dev/usb/lp 0', '/dev/lp0;reboot'])
			expect(devicePath(bad), bad).toBe('p910nd.err_device');
	});

	it('offers the first free port to a new printer', () => {
		expect(freePort([])).toBe('0');
		expect(freePort(['', '1', '3'])).toBe('2');
		expect(freePort(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'])).toBe('0');
	});

	it('checks the mDNS product and IEEE 1284 command set as clients expect them', () => {
		expect(ieeeProduct('')).toBeNull();
		expect(ieeeProduct('(LaserJet 2025)')).toBeNull();
		expect(ieeeProduct('LaserJet 2025')).toBe('p910nd.err_product');
		expect(ieeeProduct('()')).toBe('p910nd.err_product');
		expect(ieeeCommands('PCL,PS,PDF')).toBeNull();
		expect(ieeeCommands('PS, PCL')).toBe('p910nd.err_cmd');
		expect(ieeeCommands('PS,,PCL')).toBe('p910nd.err_cmd');
	});
});
