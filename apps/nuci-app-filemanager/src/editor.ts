// SPDX-License-Identifier: Apache-2.0
export const EDIT_MAX = 1048576;
export function hex(bytes: Uint8Array): string {
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
		.reduce<string[]>((rows, v, i) => {
			if (i % 16 === 0) rows.push(v);
			else rows[rows.length - 1] += ' ' + v;
			return rows;
		}, [])
		.join('\n');
}
export function unhex(value: string): Uint8Array {
	const clean = value.replace(/\s/g, '');
	if (clean.length % 2 || !/^[a-f0-9]*$/i.test(clean) || clean.length > EDIT_MAX * 2)
		throw Error('filemanager.invalid_hex');
	return Uint8Array.from(clean.match(/../g) ?? [], (v) => parseInt(v, 16));
}
export function text(bytes: Uint8Array): { value: string; bom: boolean } {
	if (bytes.includes(0)) throw Error('filemanager.binary');
	const bom = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191;
	return {
		value: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
			bom ? bytes.slice(3) : bytes,
		),
		bom,
	};
}
export function encode(value: string, bom: boolean): Uint8Array {
	return new TextEncoder().encode((bom ? '\ufeff' : '') + value);
}
export interface Layout {
	height: number;
	editorHeight: number;
	nameWidth: number;
	sizeWidth: number;
	lineNumbers: boolean;
	hidden: boolean;
}
export const defaults: Layout = {
	height: 400,
	editorHeight: 400,
	nameWidth: 220,
	sizeWidth: 140,
	lineNumbers: true,
	hidden: true,
};
export function layout(value: unknown): Layout {
	const out = { ...defaults };
	if (typeof value !== 'object' || value === null) return out;
	for (const k of ['height', 'editorHeight', 'nameWidth', 'sizeWidth'] as const) {
		const v = (value as Partial<Layout>)[k];
		if (typeof v === 'number' && Number.isFinite(v))
			out[k] = Math.round(
				Math.max(
					k.includes('Width') ? 80 : 160,
					Math.min(k.includes('Width') ? 800 : 1200, v),
				),
			);
	}
	for (const k of ['lineNumbers', 'hidden'] as const)
		if (typeof (value as Partial<Layout>)[k] === 'boolean') out[k] = (value as Layout)[k];
	return out;
}
