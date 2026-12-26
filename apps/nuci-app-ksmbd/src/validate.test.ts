// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	description,
	mask,
	shareName,
	sharePath,
	templateText,
	users,
	workgroup,
} from './validate';

describe('ksmbd settings', () => {
	it('protects the generated file: sed replacements and section boundaries', () => {
		expect(description('My router')).toBeNull();
		for (const v of ['bad#delimiter', 'bad&replacement', 'bad\\escape', 'bad\nline'])
			expect(description(v), v).toBe('ksmbd.invalid_text');
		for (const v of ['global', 'IPC$', 'share]', 'share/path', ' x'])
			expect(shareName(v), v).toBe('ksmbd.invalid_name');
		expect(shareName('Family photos')).toBeNull();
		expect(workgroup('LONGERTHAN15CHARACTER')).toBe('ksmbd.invalid_workgroup');
	});

	it('keeps spaces in paths and bounds masks and user lists', () => {
		expect(sharePath('/mnt/Family photos')).toBeNull();
		for (const v of ['/mnt/../etc', 'mnt', '/a[b]'])
			expect(sharePath(v), v).toBe('ksmbd.invalid_path');
		expect(mask('0640')).toBeNull();
		expect(mask('0688')).toBe('ksmbd.invalid_mask');
		expect(users('alice,bob root')).toBeNull();
		expect(users('alice;reboot')).toBe('ksmbd.invalid_users');
	});

	it('wants the placeholders of the template', () => {
		const ok =
			'# x\n[global]\n\tnetbios name = |NAME|\n |DESCRIPTION||WORKGROUP||INTERFACES|\n';
		expect(templateText(ok)).toBeNull();
		expect(templateText(ok.replace('|NAME|', 'router'))).toBe('ksmbd.invalid_template');
		expect(templateText(`[share]\n${ok}`)).toBe('ksmbd.invalid_template');
		expect(templateText(ok + 'ä'.repeat(8200))).toBe('ksmbd.invalid_template');
	});
});
