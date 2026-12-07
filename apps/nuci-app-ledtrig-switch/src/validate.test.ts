// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { mask, ports, validate } from './validate';
describe('native switch LED masks', () => {
	it('supports full u32 ports and byte speeds with explicit hex/decimal semantics', () => {
		expect(mask('0xffffffff', 4294967295)).toBe(4294967295);
		expect(ports('0x80000001')).toEqual([0, 31]);
		expect(mask('0xff', 255)).toBe(255);
		for (const v of ['010', '-1', '4294967296', '0x100000000', '1;reboot'])
			expect(mask(v, 4294967295)).toBeNull();
	});
	it('requires a safe LED name and one of the native trigger names', () => {
		expect(
			validate({
				sysfs: 'router:green:link',
				trigger: 'switch0',
				port_mask: '0x1f',
				speed_mask: '0xf',
			}),
		).toBeNull();
		expect(validate({ sysfs: '../outside', trigger: 'switch0' })).toBe('sysfs');
		expect(validate({ sysfs: 'led0', trigger: 'switch2' })).toBe('trigger');
		expect(validate({ sysfs: 'led0', trigger: 'switch1', speed_mask: '256' })).toBe(
			'speed_mask',
		);
	});
});
