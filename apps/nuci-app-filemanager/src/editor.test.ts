// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { hex, unhex, text, encode, layout, defaults } from './editor';
import { name, path } from './validate';
describe('file manager editor', () => {
	it('round trips every byte through hexadecimal and rejects malformed pairs', () => {
		const data = Uint8Array.from({ length: 256 }, (_, i) => i);
		expect(unhex(hex(data))).toEqual(data);
		for (const v of ['0', 'xyz', 'aa-f0']) expect(() => unhex(v)).toThrow();
	});
	it('preserves UTF-8 BOM and Unicode, and refuses binary or invalid UTF-8 text', () => {
		const data = encode('文件\r\nhello', true),
			decoded = text(data);
		expect(decoded.bom).toBe(true);
		expect(encode(decoded.value, decoded.bom)).toEqual(data);
		expect(() => text(Uint8Array.of(255))).toThrow();
		expect(() => text(Uint8Array.of(0))).toThrow();
	});
	it('bounds persisted layout and rejects unsafe file names', () => {
		expect(layout(null)).toEqual(defaults);
		expect(layout({ height: 999999, nameWidth: -10, lineNumbers: false })).toMatchObject({
			height: 1200,
			nameWidth: 80,
			lineNumbers: false,
		});
		expect(path('/etc/../tmp')).not.toBeNull();
		expect(name('.nuci-upload-owned')).not.toBeNull();
		expect(name('文件.txt')).toBeNull();
	});
});
