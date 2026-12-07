// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { normalize, selection, validate } from './validate';
it('normalizes old root port IDs and preserves canonical nested hub ports', () => {
	expect(normalize('2-3')).toBe('usb2-port3');
	expect(normalize('1-2.3-port4')).toBe('1-2.3-port4');
	expect(selection('2-3 usb2-port3\n1-2-port4')).toEqual(['usb2-port3', '1-2-port4']);
	expect(selection('')).toEqual([]);
});
it('rejects traversal, ambiguous ports, oversized topology and malformed profiles', () => {
	for (const p of [
		'../ports/1',
		'usb0-port1',
		'usb256-port1',
		'usb1-port256',
		'usb01-port1',
		'1-2.0-port1',
		'1-2.3.4.5.6.7.8.9-port1',
		'usb1-port1\n',
	])
		expect(normalize(p)).toBeNull();
	expect(selection(Array(65).fill('1-1').join(' '))).toBeNull();
	expect(validate({ sysfs: '../led', port: '' })).toBe('sysfs');
	expect(validate({ sysfs: 'led', port: 'invalid' })).toBe('port');
	expect(validate({ sysfs: 'led', port: '1-1' })).toBeNull();
});
