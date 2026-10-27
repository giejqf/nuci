// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	credentialValidator,
	entryValidator,
	otherCredentials,
	parseCredentials,
	withCredential,
	withoutCredentials,
} from './credentials';

describe('credentials', () => {
	it('reads quoted and bare entries', () => {
		expect([...parseCredentials(['A="x y"', "B='z'", 'C=plain', 'junk', 'D='])]).toEqual([
			['A', 'x y'],
			['B', 'z'],
			['C', 'plain'],
			['D', ''],
		]);
	});

	it('writes single-quoted entries in place and drops empty values', () => {
		const list = ['A="old"', 'B=keep', 'junk'];
		expect(withCredential(list, 'A', 'new')).toEqual(["A='new'", 'B=keep', 'junk']);
		expect(withCredential(list, 'C', 'v')).toEqual(['A="old"', 'B=keep', 'junk', "C='v'"]);
		expect(withCredential(list, 'A', '')).toEqual(['B=keep', 'junk']);
		expect(withCredential(['A=1', 'A=2'], 'A', '3')).toEqual(["A='3'"]);
	});

	it('keeps values with shell characters inside the quotes and refuses what could leave them', () => {
		expect(withCredential([], 'T', 'a b$c`d;e"f\\g')).toEqual(["T='a b$c`d;e\"f\\g'"]);
		expect(credentialValidator("x'; reboot; '")).toBe('acme.credential_invalid');
		expect(credentialValidator('line\nbreak')).toBe('acme.credential_invalid');
		expect(credentialValidator('tok$en')).toBeNull();
		expect(() => withCredential([], 'T', "a'b")).toThrow();
		expect(() => withCredential([], 'T; reboot', 'x')).toThrow();
		expect(() => withCredential([], '1T', 'x')).toThrow();
	});

	it('removes and counts entries by variable name', () => {
		const list = ['A=1', "B='2'", 'OTHER=3', 'junk'];
		expect(withoutCredentials(list, ['A', 'B'])).toEqual(['OTHER=3', 'junk']);
		expect(otherCredentials(list, ['A', 'B'])).toBe(2);
	});

	it('accepts hand-typed entries only in forms that cannot run code', () => {
		for (const ok of ['', 'A=b', "A='x y;z'", 'A="x y"', 'KEY_1=tok-en.v1:/@'])
			expect(entryValidator(ok), ok).toBeNull();
		for (const bad of [
			'A',
			'1A=b',
			'A=b c',
			'A=b;reboot',
			'A=$(reboot)',
			'A=`reboot`',
			'A="$HOME"',
			"A='x'; reboot",
			"A='x'y'",
			'A=x\ny',
		])
			expect(entryValidator(bad), bad).toBe('acme.entry_invalid');
	});
});
