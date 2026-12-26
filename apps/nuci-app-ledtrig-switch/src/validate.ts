// SPDX-License-Identifier: Apache-2.0

/** The kernel reads both masks as unsigned numbers, decimal or 0x… */
export function mask(value: string, max: number): number | null {
	if (!/^(0[xX][0-9a-fA-F]{1,8}|0|[1-9]\d{0,9})$/.test(value)) return null;
	const n = Number(value);
	return n <= max ? n : null;
}

/** The numbers of the bits set in a mask with `width` bits. */
export function bits(value: string, width: number): string[] {
	const n = mask(value, 2 ** 32 - 1) ?? 0;
	return Array.from({ length: width }, (_, bit) => bit)
		.filter((bit) => Math.floor(n / 2 ** bit) % 2 === 1)
		.map(String);
}

export const toMask = (selected: string[]) =>
	`0x${selected.reduce((sum, bit) => sum + 2 ** Number(bit), 0).toString(16)}`;
