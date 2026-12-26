// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { arithmetic, atLeast, brightness, deviceName, inBounds, monitorId } from './validate';

describe('native RSSI arithmetic and references', () => {
	it('clamps inclusive ranges and supports inverted signed factors without overflow', () => {
		expect(brightness(50, 0, 100, 0, 2)).toBe(100);
		expect(brightness(100, 0, 100, 50, 2)).toBe(255);
		expect(brightness(49, 50, 100, 0, 2)).toBe(0);
		expect(brightness(50, 0, 100, -100, -2)).toBe(100);
		expect(arithmetic('-100', '-2')).toBe(true);
		expect(arithmetic('0', '2147483647')).toBe(false);
		expect(arithmetic('-2147483647', '-1')).toBe(false);
	});
	it('reports an overflow at the field that causes it', () => {
		expect(inBounds('factor', '0')('2')).toBeNull();
		expect(inBounds('factor', '0')('2147483547')).toBe('rssi.arithmetic');
		expect(inBounds('offset', '3')('2147483547')).toBe('rssi.arithmetic');
		expect(inBounds('offset', '1')('x')).toBe('validate.integer');
	});
	it('rejects argument injection and a reversed quality range', () => {
		expect(deviceName('phy0-sta0')).toBeNull();
		expect(deviceName('--version')).toBe('rssi.device_invalid');
		expect(monitorId('wifi-5')).toBe('rssi.id_invalid');
		expect(atLeast('90')('10')).toBe('rssi.range_invalid');
		expect(atLeast('10')('10')).toBeNull();
	});
});
