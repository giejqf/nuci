// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { validateMask, validatePath, validateShareName, validateUInt } from './validate';

describe('samba4 validators', () => {
	it('validates share names and absolute paths', () => {
		expect(validateShareName('public')).toBeNull();
		expect(validateShareName('')).toBe('app.samba4.err.shareName');
		expect(validateShareName('bad[share]')).toBe('app.samba4.err.shareName');

		expect(validatePath('/mnt/usb')).toBeNull();
		expect(validatePath('mnt/usb')).toBe('app.samba4.err.path');
		expect(validatePath('/mnt/../etc')).toBe('app.samba4.err.path');
	});

	it('validates octal masks and uinteger limits', () => {
		expect(validateMask('0666')).toBeNull();
		expect(validateMask('0777')).toBeNull();
		expect(validateMask('0888')).toBe('app.samba4.err.mask');
		expect(validateMask('777')).toBe('app.samba4.err.mask');

		expect(validateUInt('500')).toBeNull();
		expect(validateUInt('-1')).toBe('app.samba4.err.uint');
	});
});
