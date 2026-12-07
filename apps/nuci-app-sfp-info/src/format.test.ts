// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { activeFlagKeys, formatDateCode, formatMetric, mwToDbm } from './format';

describe('sfp-info formatting helpers', () => {
	it('formats date codes, metrics and optical dBm conversion', () => {
		expect(formatDateCode('250115')).toBe('2025-01-15');
		expect(formatDateCode(null)).toBe('—');
		expect(formatMetric(41.52, '°C', 1)).toBe('41.5 °C');
		expect(formatMetric(null, 'V', 3)).toBe('—');
		expect(mwToDbm(1)).toBeCloseTo(0, 5);
		expect(mwToDbm(0.1)).toBeCloseTo(-10, 5);
		expect(mwToDbm(0)).toBeNull();
	});

	it('extracts active alarm/warning flags', () => {
		expect(activeFlagKeys({ temp_high: true, voltage_low: false, rx_power_low: true })).toEqual(
			['temp_high', 'rx_power_low'],
		);
		expect(activeFlagKeys(undefined)).toEqual([]);
	});
});
