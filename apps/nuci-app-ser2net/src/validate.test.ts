// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { validateDevice, validateLedName, validatePort, validateUInt } from './validate';

describe('ser2net validators', () => {
	it('validates TCP ports, timeouts and serial devices', () => {
		expect(validatePort('2000')).toBeNull();
		expect(validatePort('0')).toBe('app.ser2net.err.port');
		expect(validatePort('70000')).toBe('app.ser2net.err.port');

		expect(validateUInt('0')).toBeNull();
		expect(validateUInt('-1')).toBe('app.ser2net.err.uint');

		expect(validateDevice('/dev/ttyUSB0')).toBeNull();
		expect(validateDevice('/etc/passwd')).toBe('app.ser2net.err.device');
		expect(validateDevice('/dev/../etc')).toBe('app.ser2net.err.device');
	});

	it('validates named LED section identifiers', () => {
		expect(validateLedName('tx_led', ['rx_led'])).toBeNull();
		expect(validateLedName('bad-name', [])).toBe('app.ser2net.err.ledName');
		expect(validateLedName('rx_led', ['rx_led'])).toBe('app.ser2net.err.ledDuplicate');
	});
});
