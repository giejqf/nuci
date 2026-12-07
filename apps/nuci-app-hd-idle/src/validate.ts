// SPDX-License-Identifier: Apache-2.0
export const factors: Record<string, number> = {
	seconds: 1,
	minutes: 60,
	hours: 3600,
	days: 86400,
};
export function interval(value: string, unit: string): string | null {
	return !value ||
		(/^(0|[1-9][0-9]{0,9})$/.test(value) &&
			Object.hasOwn(factors, unit) &&
			Number(value) * factors[unit]! <= 2147483647)
		? null
		: 'hdidle.invalid_interval';
}
export function disk(value: string): string | null {
	return /^sd[a-z]+$/.test(value) && value.length <= 31 ? null : 'hdidle.invalid_disk';
}
