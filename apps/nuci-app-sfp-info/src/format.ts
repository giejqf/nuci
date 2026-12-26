// SPDX-License-Identifier: Apache-2.0
import type { SfpModule } from './api';

export type Quantity = 'temperature' | 'voltage' | 'bias' | 'tx' | 'rx';

export interface Reading {
	quantity: Quantity;
	/** QSFP modules have several; 0 for a module's only one. */
	lane: number;
	value: number | null;
	/** Alarm thresholds. */
	low: number | null;
	high: number | null;
}

const UNITS: Record<Quantity, { unit: string; digits: number }> = {
	temperature: { unit: '°C', digits: 1 },
	voltage: { unit: 'V', digits: 2 },
	bias: { unit: 'mA', digits: 1 },
	tx: { unit: 'dBm', digits: 1 },
	rx: { unit: 'dBm', digits: 1 },
};

export function mwToDbm(mw: number | null | undefined): number | null {
	if (mw == null || mw <= 0) return null;
	return 10 * Math.log10(mw);
}

/** The module's readings, lane by lane; empty when it does not measure anything. */
export function readings(m: SfpModule): Reading[] {
	const limit = (key: string) => m.thresholds[key] ?? null;
	const d = m.diagnostics;
	const lanes = m.channels.length > 1 ? m.channels : [{ ...d, channel: 0 }];
	return [
		{
			quantity: 'temperature' as const,
			lane: 0,
			value: d.temperature_c,
			low: limit('temp_low_c'),
			high: limit('temp_high_c'),
		},
		{
			quantity: 'voltage' as const,
			lane: 0,
			value: d.voltage_v,
			low: limit('voltage_low_v'),
			high: limit('voltage_high_v'),
		},
		...lanes.map((l) => ({
			quantity: 'bias' as const,
			lane: l.channel,
			value: l.bias_current_ma,
			low: limit('tx_bias_low_ma'),
			high: limit('tx_bias_high_ma'),
		})),
		...lanes.map((l) => ({
			quantity: 'tx' as const,
			lane: l.channel,
			value: l.tx_power_dbm,
			low: mwToDbm(limit('tx_power_low_mw')),
			high: mwToDbm(limit('tx_power_high_mw')),
		})),
		...lanes.map((l) => ({
			quantity: 'rx' as const,
			lane: l.channel,
			value: l.rx_power_dbm,
			low: mwToDbm(limit('rx_power_low_mw')),
			high: mwToDbm(limit('rx_power_high_mw')),
		})),
	].filter((r) => r.value !== null || r.low !== null || r.high !== null);
}

/** Active alarms, then warnings that are not alarms already. */
export function flags(m: SfpModule): { key: string; alarm: boolean }[] {
	const on = (list: Record<string, boolean>) => Object.keys(list).filter((key) => list[key]);
	const alarms = on(m.alarms);
	return [
		...alarms.map((key) => ({ key, alarm: true })),
		...on(m.warnings)
			.filter((key) => !alarms.includes(key))
			.map((key) => ({ key, alarm: false })),
	];
}

/** SFF-8472 date code, YYMMDD plus an optional lot number. */
export function formatDateCode(code: string | null, locale: string): string {
	const m = /^(\d{2})(\d{2})(\d{2})/.exec(code?.trim() ?? '');
	if (!m) return code?.trim() || '—';
	const date = new Date(Date.UTC(2000 + Number(m[1]), Number(m[2]) - 1, Number(m[3])));
	return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

const number = (v: number, digits: number, locale: string) =>
	new Intl.NumberFormat(locale, {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	}).format(v);

export function formatValue(v: number | null, quantity: Quantity, locale: string): string {
	const { unit, digits } = UNITS[quantity];
	return v === null ? '—' : `${number(v, digits, locale)}\u00a0${unit}`;
}

export function formatRange(
	low: number | null,
	high: number | null,
	quantity: Quantity,
	locale: string,
): string {
	if (low === null && high === null) return '—';
	const { unit, digits } = UNITS[quantity];
	const side = (v: number | null) => (v === null ? '…' : number(v, digits, locale));
	return `${side(low)} – ${side(high)}\u00a0${unit}`;
}
