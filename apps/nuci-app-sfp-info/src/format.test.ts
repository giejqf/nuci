// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { SfpModule } from './api';
import { flags, formatDateCode, formatRange, formatValue, mwToDbm, readings } from './format';

const module = (over: Partial<SfpModule>): SfpModule => ({
	iface: 'sfp0',
	present: true,
	identifier: 'SFP',
	connector: null,
	wavelength: null,
	vendor_name: null,
	vendor_oui: null,
	vendor_pn: null,
	vendor_rev: null,
	vendor_sn: null,
	date_code: null,
	transceiver_type: [],
	diagnostics: {
		temperature_c: null,
		voltage_v: null,
		bias_current_ma: null,
		tx_power_mw: null,
		tx_power_dbm: null,
		rx_power_mw: null,
		rx_power_dbm: null,
	},
	channels: [],
	alarms: {},
	warnings: {},
	thresholds: {},
	...over,
});

describe('sfp-info', () => {
	it('formats values, limits and date codes', () => {
		expect(formatValue(41.52, 'temperature', 'en')).toBe('41.5\u00a0°C');
		expect(formatValue(41.52, 'temperature', 'de')).toBe('41,5\u00a0°C');
		expect(formatValue(null, 'voltage', 'en')).toBe('—');
		expect(formatRange(-5, 75, 'temperature', 'en')).toBe('-5.0 – 75.0\u00a0°C');
		expect(formatRange(null, 75, 'temperature', 'en')).toBe('… – 75.0\u00a0°C');
		expect(formatRange(null, null, 'rx', 'en')).toBe('—');
		expect(formatDateCode('250115', 'en')).toBe('Jan 15, 2025');
		expect(formatDateCode('250115A', 'de')).toBe('15.01.2025');
		expect(formatDateCode(null, 'en')).toBe('—');
		expect(mwToDbm(0.1)).toBeCloseTo(-10, 5);
		expect(mwToDbm(0)).toBeNull();
	});

	it('lists every lane of a QSFP module', () => {
		const lane = (channel: number, tx: number) => ({
			channel,
			bias_current_ma: 30 + channel,
			tx_power_mw: tx,
			tx_power_dbm: mwToDbm(tx),
			rx_power_mw: null,
			rx_power_dbm: null,
		});
		const rows = readings(module({ channels: [lane(1, 1), lane(2, 0.1)] }));
		expect(rows.map((r) => [r.quantity, r.lane])).toEqual([
			['bias', 1],
			['bias', 2],
			['tx', 1],
			['tx', 2],
		]);
		expect(rows[3]!.value).toBeCloseTo(-10, 5);
	});

	it('has nothing to show for a cable without monitoring', () => {
		expect(readings(module({}))).toEqual([]);
	});

	it('shows a warning only once when it is an alarm as well', () => {
		expect(
			flags(
				module({
					alarms: { rx_power_low: true, temp_high: false },
					warnings: { rx_power_low: true, temp_high: true },
				}),
			),
		).toEqual([
			{ key: 'rx_power_low', alarm: true },
			{ key: 'temp_high', alarm: false },
		]);
	});
});
