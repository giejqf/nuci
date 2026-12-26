// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import type { Entry } from './api';
import { hex, unhex, text, encode, layout, defaults, places } from './editor';
import { compare, name, octal, path } from './validate';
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
	it('checks permissions and tells where matches are', () => {
		expect(octal('640')).toBeNull();
		for (const v of ['', '64', '0640', '680', '640\n']) expect(octal(v)).not.toBeNull();
		const data = encode('one\ntwo two\nthree', false);
		expect(places(data, [0, 4, 8, 12], false)).toBe('1, 2, 3');
		expect(places(data, [0, 4], true)).toBe('00000000, 00000004');
	});
	it('sorts directories first and breaks ties by name', () => {
		const entry = (name: string, size: number, directory = false) =>
			({ name, size, directory, mtime: 0 }) as Entry;
		const list = [entry('b', 1), entry('c', 2), entry('a', 1), entry('z', 0, true)];
		const names = (sort: string) => list.toSorted(compare(sort, 'en')).map((e) => e.name);
		expect(names('name')).toEqual(['z', 'a', 'b', 'c']);
		expect(names('name-desc')).toEqual(['z', 'c', 'b', 'a']);
		expect(names('size-desc')).toEqual(['z', 'c', 'a', 'b']);
	});
});
