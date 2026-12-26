// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { globalText, mask, modules, shareName, sharePath, users } from './validate';

const refused = (check: (v: string) => string | null, values: string[]) =>
	values.filter((v) => check(v) !== null);

describe('samba4 validators', () => {
	it('refuses what breaks the generated smb.conf', () => {
		expect(refused(globalText, ['', 'WORKGROUP', "Files of Anna's router", 'UTF-8'])).toEqual(
			[],
		);
		const bad = ['a#b', 'a&b', 'a\\b', 'a\nb', '|NAME|', '[global]', 'a;b'];
		expect(refused(globalText, bad)).toEqual(bad);
	});

	it('needs a share name that is free and not [global]', () => {
		const name = shareName(() => ['Public']);
		expect(refused(name, ['media', 'My files', 'backup$'])).toEqual([]);
		expect(name('')).toBe('app.samba4.err_name');
		expect(name('bad[share]')).toBe('app.samba4.err_name');
		expect(name('100%s')).toBe('app.samba4.err_name');
		expect(name('public')).toBe('app.samba4.err_name_taken');
		expect(name('GLOBAL')).toBe('app.samba4.err_name_taken');
	});

	it('takes absolute paths, octal masks, user and module lists', () => {
		expect(refused(sharePath, ['/mnt/usb drive', '/'])).toEqual([]);
		expect(refused(sharePath, ['', 'mnt', '/mnt/../etc', '/a\nb'])).toHaveLength(4);
		expect(refused(mask, ['', '0666', '777'])).toEqual([]);
		expect(refused(mask, ['0888', '7', '07777'])).toHaveLength(3);
		expect(refused(users, ['', 'anna', 'anna, ben @family'])).toEqual([]);
		expect(refused(users, ['anna;ben', 'a[b]'])).toHaveLength(2);
		expect(refused(modules, ['', 'recycle', 'recycle full_audit:log'])).toEqual([]);
		expect(refused(modules, ['a,b', '../x'])).toHaveLength(2);
	});
});
