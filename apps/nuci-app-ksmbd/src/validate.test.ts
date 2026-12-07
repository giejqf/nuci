// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { fieldOk, validate, defaults } from './validate';
describe('KSMBD native draft constraints', () => {
	it('protects native sed replacements and INI section boundaries', () => {
		expect(fieldOk('description', 'My router')).toBe(true);
		for (const v of ['bad#delimiter', 'bad&replacement', 'bad\\escape', 'bad\nline'])
			expect(fieldOk('description', v)).toBe(false);
		for (const v of ['global', 'IPC$', 'share]', 'share/path'])
			expect(fieldOk('name', v)).toBe(false);
		expect(fieldOk('name', 'Family photos')).toBe(true);
		expect(fieldOk('workgroup', 'LONGERTHAN15CHARACTER')).toBe(false);
	});
	it('requires share paths and bounds masks/user lists while retaining spaces in paths', () => {
		expect(validate({ ...defaults, name: 'photos', path: '/mnt/Family photos' })).toBeNull();
		expect(validate({ ...defaults, name: 'photos', path: '/mnt/../etc' })).toBe('path');
		expect(validate({ ...defaults, name: 'photos' })).toBe('path');
		expect(fieldOk('create_mask', '0688')).toBe(false);
		expect(fieldOk('users', 'alice,bob root')).toBe(true);
		expect(fieldOk('users', 'alice;reboot')).toBe(false);
	});
});
