// SPDX-License-Identifier: Apache-2.0
// Axis helpers: clean tick values and compact labels.

import { getLocale } from '@nuci/i18n';

/** Round `max` up to a clean axis maximum and return `count`+1 ticks from `min`. */
export function niceTicks(min: number, max: number, count = 4): number[] {
	if (!Number.isFinite(max) || max <= min) max = min + 1;
	const raw = (max - min) / count;
	const mag = 10 ** Math.floor(Math.log10(raw));
	const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
	const ticks: number[] = [];
	for (let v = min; v < max + step * 0.999; v += step) ticks.push(Number(v.toPrecision(12)));
	if (ticks.length < 2) ticks.push(min + step);
	return ticks;
}

/** 0 / 950 / 1.2K / 3.4M style compact numbers, with the separators of the active language. */
export function compact(n: number): string {
	const abs = Math.abs(n);
	const [scale, unit] =
		abs >= 1e9 ? [1e9, 'G'] : abs >= 1e6 ? [1e6, 'M'] : abs >= 1e3 ? [1e3, 'K'] : [1, ''];
	const maximumFractionDigits = abs / scale >= 10 ? 0 : unit ? 1 : 2;
	return (n / scale).toLocaleString(getLocale(), { maximumFractionDigits }) + unit;
}
