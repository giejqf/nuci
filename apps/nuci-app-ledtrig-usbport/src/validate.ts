// SPDX-License-Identifier: Apache-2.0
export const fields = ['name', 'sysfs', 'port'] as const;
export function normalize(value: string): string | null {
	if (value.trim() !== value) return null;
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
export function selection(value: string): string[] | null {
	const input = value.trim() ? value.trim().split(/\s+/) : [];
	if (input.length > 64) return null;
	const out = input.map(normalize);
	return out.some((v) => v === null) ? null : [...new Set(out as string[])];
}
export function validate(v: Record<string, string>): string | null {
	if (!/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/.test(v.sysfs ?? '')) return 'sysfs';
	if (selection(v.port ?? '') === null) return 'port';
	return null;
}
