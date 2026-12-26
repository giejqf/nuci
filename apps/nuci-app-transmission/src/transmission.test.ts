// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { count, directory, ratio, text, url, webPath, whitelist } from './transmission';

const ok = (check: (v: string) => string | null, ...values: string[]) =>
	expect(values.filter((v) => check(v) !== null)).toEqual([]);
const bad = (check: (v: string) => string | null, ...values: string[]) =>
	expect(values.filter((v) => check(v) === null)).toEqual([]);

describe('transmission settings', () => {
	it('refuses text that would break the generated settings.json', () => {
		ok(text, '', 'admin', "it's", 'pass word#1');
		bad(text, 'a"b', 'a\\b', 'a\nb');
	});

	it('takes absolute directories, web paths and http addresses', () => {
		ok(directory, '', '/mnt/usb disk/downloads');
		bad(directory, 'downloads', '/mnt/../etc', '/mnt/"x');
		ok(webPath, '', '/', '/transmission/', '/a/b/');
		bad(webPath, 'transmission', '/transmission', '/a b/');
		ok(url, '', 'https://example.com/list.gz');
		bad(url, 'example.com/list', 'ftp://example.com/list', 'http://');
	});

	it('bounds numbers and whitelists', () => {
		ok(ratio, '', '2', '2.0000');
		bad(ratio, '-1', '2,5', '1.23456');
		ok(count, '', '0', '240');
		bad(count, '-1', '1.5', '1000001');
		ok(whitelist, '', '127.0.0.1,192.168.1.*', 'fd00::1, *.lan');
		bad(whitelist, '192.168.1.0/24', 'a b', 'a,,b');
	});
});
