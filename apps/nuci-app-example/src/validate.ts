// SPDX-License-Identifier: Apache-2.0
export function count(value: string): string | null {
	return /^(0|[1-9][0-9]{0,6})$/.test(value) && Number(value) <= 1000000
		? null
		: 'example.invalid_count';
}
export function text(value: string): string | null {
	return new TextEncoder().encode(value).length <= 160 && !/[\0\r\n]/.test(value)
		? null
		: 'example.invalid_text';
}
