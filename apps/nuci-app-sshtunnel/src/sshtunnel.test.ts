// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { validateKeyName, validatePort, validateServerId } from './sshtunnel';

describe('sshtunnel validators', () => {
	it('validates UCI server names and SSH key names', () => {
		expect(validateServerId('bastion_1')).toBeNull();
		expect(validateServerId('')).toBe('empty');
		expect(validateServerId('bad-name')).toBe('invalid');
		expect(validateKeyName('id_ed25519')).toBeNull();
		expect(validateKeyName('lab_key')).toBeNull();
		expect(validateKeyName('')).toBe('empty');
		expect(validateKeyName('../bad')).toBe('invalid');
	});

	it('validates TCP port values', () => {
		expect(validatePort('22')).toBeNull();
		expect(validatePort('', true)).toBeNull();
		expect(validatePort('', false)).toBe('invalid');
		expect(validatePort('0')).toBe('invalid');
		expect(validatePort('65536')).toBe('invalid');
	});
});
