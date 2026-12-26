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
/** Where matches are: line numbers of a text, hexadecimal offsets otherwise. */
export function places(data: Uint8Array, offsets: number[], asHex: boolean): string {
	if (asHex) return offsets.map((n) => n.toString(16).padStart(8, '0')).join(', ');
	const lines = new Set<number>();
	let line = 1,
		at = 0;
	for (const offset of offsets) {
		for (; at < offset; at++) if (data[at] === 10) line++;
		lines.add(line);
	}
	return [...lines].join(', ');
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
	height: 480,
	editorHeight: 480,
	nameWidth: 220,
	sizeWidth: 110,
	lineNumbers: true,
	hidden: true,
};
export const SIZES = ['height', 'editorHeight', 'nameWidth', 'sizeWidth'] as const;
/** Smallest and largest number of pixels. */
export const bounds = (key: (typeof SIZES)[number]): [number, number] =>
	key.endsWith('Width') ? [80, 800] : [160, 1200];

/** Stored preferences may be missing, old or damaged: take what is usable. */
export function layout(value: unknown): Layout {
	const out = { ...defaults };
	if (typeof value !== 'object' || value === null) return out;
	const stored = value as Partial<Layout>;
	for (const key of SIZES) {
		const [min, max] = bounds(key);
		const v = stored[key];
		if (typeof v === 'number' && Number.isFinite(v))
			out[key] = Math.round(Math.max(min, Math.min(max, v)));
	}
	for (const key of ['lineNumbers', 'hidden'] as const)
		if (typeof stored[key] === 'boolean') out[key] = stored[key];
	return out;
}
