// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { normalize, portName, selection } from './validate';

it('normalizes old root port IDs and preserves canonical nested hub ports', () => {
	expect(normalize('2-3')).toBe('usb2-port3');
	expect(normalize('1-2.3-port4')).toBe('1-2.3-port4');
	expect(selection(['2-3', 'usb2-port3', '1-2-port4'])).toEqual(['usb2-port3', '1-2-port4']);
	expect(selection([])).toEqual([]);
});
it('rejects traversal, ambiguous ports and oversized topology', () => {
	for (const p of [
		'../ports/1',
		'usb0-port1',
		'usb256-port1',
		'usb1-port256',
		'usb01-port1',
		'1-2.0-port1',
		'1-2.3.4.5.6.7.8.9-port1',
		'usb1-port1\n',
	]) {
		expect(normalize(p)).toBeNull();
		expect(portName(p)).toBe('usbled.port_invalid');
	}
	expect(portName('1-1')).toBeNull();
});
