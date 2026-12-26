// SPDX-License-Identifier: Apache-2.0
import { formatDuration } from '@nuci/ui';

const UNITS: [name: string, seconds: number][] = [
	['second', 1],
	['millisecond', 1e-3],
	['microsecond', 1e-6],
	['nanosecond', 1e-9],
];

/** A clock offset in the unit that suits it: 0.0000042 s is "4.2 μs". */
export function offset(seconds: number | null | undefined, locale: string): string {
	if (seconds == null) return '—';
	const size = Math.abs(seconds);
	const [unit, scale] = (
		size === 0 ? UNITS[0] : (UNITS.find(([, s]) => size >= s) ?? UNITS.at(-1))
	)!;
	return new Intl.NumberFormat(locale, {
		style: 'unit',
		unit,
		unitDisplay: 'narrow',
		maximumSignificantDigits: 3,
	}).format(seconds / scale);
}

/** A polling interval, 2^exponent seconds. */
export function interval(exponent: number, locale: string): string {
	return exponent < 0 ? offset(2 ** exponent, locale) : formatDuration(2 ** exponent);
}

export function number(value: number | null | undefined, locale: string, digits = 3): string {
	return value == null
		? '—'
		: new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value);
}
