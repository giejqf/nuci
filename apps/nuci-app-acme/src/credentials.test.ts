// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	credentialNames,
	credentialValidator,
	nameValidator,
	withCredentials,
} from './credentials';

describe('acme credentials', () => {
	it('lists the variables that are set, never their values', () => {
		expect(
			credentialNames(['CF_Token="s3cret"', "CF_Email='a@b'", 'A=1', 'A=2', 'junk']),
		).toEqual(['CF_Token', 'CF_Email', 'A']);
	});

	it('writes single-quoted entries in place and keeps everything else', () => {
		const list = ['A="old"', 'B=keep', 'junk'];
		expect(withCredentials(list, [['A', 'new']])).toEqual(["A='new'", 'B=keep', 'junk']);
		expect(withCredentials(list, [['C', 'v']])).toEqual([...list, "C='v'"]);
		expect(withCredentials(['A=1', 'B=2', 'A=3'], [['A', '4']])).toEqual(["A='4'", 'B=2']);
		expect(withCredentials(list, [['A', '']])).toEqual(list);
		expect(withCredentials([], [])).toEqual([]);
	});

	it('never writes what could leave the quotes or the name', () => {
		expect(withCredentials([], [['T', 'a b$c`d;e"f\\g']])).toEqual(["T='a b$c`d;e\"f\\g'"]);
		for (const bad of ["x'; reboot; '", 'line\nbreak', '\u0007']) {
			expect(credentialValidator(bad)).toBe('acme.credential_invalid');
			expect(withCredentials(['T=1'], [['T', bad]])).toEqual(['T=1']);
		}
		expect(credentialValidator('tok$en')).toBeNull();
		for (const bad of ['T; reboot', '1T', 'A B', 'A=B', 'A\nB']) {
			expect(nameValidator(bad)).toBe('acme.cred_name_invalid');
			expect(withCredentials([], [[bad, 'x']])).toEqual([]);
		}
		expect(nameValidator('KEY_1')).toBeNull();
	});
});
