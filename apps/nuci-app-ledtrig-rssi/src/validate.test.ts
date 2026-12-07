// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { arithmetic, brightness, validate, deviceOk, ledOk } from './validate';
describe('native RSSI arithmetic and references', () => {
	it('clamps inclusive ranges and supports inverted signed factors without overflow', () => {
		expect(brightness(50, 0, 100, 0, 2)).toBe(100);
		expect(brightness(100, 0, 100, 50, 2)).toBe(255);
		expect(brightness(49, 50, 100, 0, 2)).toBe(0);
		expect(brightness(50, 0, 100, -100, -2)).toBe(100);
		expect(arithmetic('-100', '-2')).toBe(true);
		expect(arithmetic('2147483647', '0')).toBe(false);
		expect(arithmetic('0', '2147483647')).toBe(false);
		expect(arithmetic('-2147483647', '-1')).toBe(false);
	});
	it('bounds microsecond intervals, rejects path/argument injection and enforces ordered quality', () => {
		expect(
			validate('monitor', { dev: 'phy0-sta0', refresh: '200000', threshold: '1' }),
		).toBeNull();
		expect(validate('monitor', { dev: 'phy0-sta0', refresh: '0', threshold: '1' })).toBe(
			'refresh',
		);
		expect(deviceOk('--version')).toBe(false);
		expect(ledOk('../outside')).toBe(false);
		expect(
			validate('profile', {
				sysfs: 'router:green:wlan',
				iface: 'rssi0',
				minq: '90',
				maxq: '10',
				offset: '0',
				factor: '1',
			}),
		).toBe('maxq');
	});
});
