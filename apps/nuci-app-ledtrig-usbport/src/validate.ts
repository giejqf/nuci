// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

/** usb1-port2, or 1-2.3-port4 behind a hub. Old configurations say 1-2 for the first form. */
export function normalize(value: string): string | null {
	const legacy = /^([1-9]\d{0,2})-([1-9]\d{0,2})$/.exec(value);
	if (legacy) value = `usb${legacy[1]}-port${legacy[2]}`;
	const m =
		/^(usb([1-9]\d{0,2})|([1-9]\d{0,2})-([1-9]\d{0,2}(?:\.[1-9]\d{0,2}){0,6}))-port([1-9]\d{0,2})$/.exec(
			value,
		);
	return m &&
		value.length <= 80 &&
		[m[2] ?? m[3]!, ...(m[4]?.split('.') ?? []), m[5]!].every((n) => Number(n) <= 255)
		? value
		: null;
}

/** Stored or typed ports in their current form, each once. */
export const selection = (values: string[]) => [...new Set(values.map((v) => normalize(v) ?? v))];

export const portName: Validator = (v) => (v === '' || normalize(v) ? null : 'usbled.port_invalid');
