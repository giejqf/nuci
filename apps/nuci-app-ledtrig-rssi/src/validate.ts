// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

export const deviceName: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,14}$/.test(v) ? null : 'rssi.device_invalid';
export const monitorId: Validator = (v) =>
	/^[A-Za-z0-9_]{1,32}$/.test(v) ? null : 'rssi.id_invalid';

/** The engine calculates with 32-bit integers. */
export function arithmetic(offset: string, factor: string): boolean {
	const o = Number(offset || '0');
	const f = Number(factor || '1');
	return [-1, 100].every((q) => {
		const n = (q + o) * f;
		return n >= -2147483648 && n <= 2147483647;
	});
}

/** For the option `offset` or `factor`, given the value of the other one. */
export const inBounds =
	(option: 'offset' | 'factor', other: string): Validator =>
	(v) => {
		const range = validators.integer(-2147483647, 2147483547)(v);
		if (range) return range;
		const fits = option === 'offset' ? arithmetic(v, other) : arithmetic(other, v);
		return fits ? null : 'rssi.arithmetic';
	};

export const atLeast =
	(low: string): Validator =>
	(v) =>
		v !== '' && Number(v) < Number(low || '0') ? 'rssi.range_invalid' : null;

/** What rssileds writes to the LED; it reaches full brightness at 255. */
export const brightness = (q: number, min: number, max: number, offset: number, factor: number) =>
	q < min || q > max ? 0 : Math.max(0, Math.min(255, (q + offset) * factor));
