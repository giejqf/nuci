// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { name, path, join, mode } from './validate';
import { base64, decode, CHUNK } from './api';
test('paths and names support UTF-8/spaces but reject controls, traversal and reserved upload names', () => {
	for (const v of ['ordinary.txt', '.hidden', '文件 name']) expect(name(v)).toBeNull();
	for (const v of ['', '..', '.', 'a/b', 'a\n', 'a\0', '.nuci-upload-test', '路'.repeat(86)])
		expect(name(v)).toBe('filebrowser.invalid_name');
	expect(path('/mnt/data/文件 name')).toBeNull();
	expect(path('/tmp/../etc')).toBe('filebrowser.invalid_path');
	expect(join('/', 'file')).toBe('/file');
	expect(join('/mnt', 'file')).toBe('/mnt/file');
	expect(mode(493)).toBe('755');
});
test('binary transport preserves complete chunks including NUL and non-UTF-8 bytes', () => {
	const bytes = Uint8Array.from({ length: CHUNK }, (_, i) => i % 256);
	expect(decode(base64(bytes))).toEqual(bytes);
	expect(decode(base64(new Uint8Array()))).toEqual(new Uint8Array());
});
