// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { validateIpv4, validatePath, validateRange, validateUInt } from './validate';

describe('rp-pppoe-server validators', () => {
	it('validates IPv4 addresses and numeric bounds', () => {
		expect(validateIpv4('')).toBeNull();
		expect(validateIpv4('10.0.0.1')).toBeNull();
		expect(validateIpv4('0.0.0.0')).toBeNull();
		expect(validateIpv4('999.0.0.1')).toBe('app.pppoe.err.ipv4');
		expect(validateIpv4('not-an-ip')).toBe('app.pppoe.err.ipv4');

		expect(validateRange('64', 1, 65534)).toBeNull();
		expect(validateRange('0', 1, 65534)).toBe('app.pppoe.err.range');
		expect(validateRange('0', 0, 65534)).toBeNull();
		expect(validateRange('70000', 0, 65534)).toBe('app.pppoe.err.range');

		expect(validateUInt('1468')).toBeNull();
		expect(validateUInt('-5')).toBe('app.pppoe.err.uint');
	});

	it('validates options file paths', () => {
		expect(validatePath('')).toBeNull();
		expect(validatePath('/etc/ppp/pppoe-server-options')).toBeNull();
		expect(validatePath('etc/ppp/options')).toBe('app.pppoe.err.path');
		expect(validatePath('/etc/../shadow')).toBe('app.pppoe.err.path');
	});
});
