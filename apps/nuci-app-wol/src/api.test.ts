// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { macValidator, normalizeMac, passwordValidator, savedMac, savedPassword } from './api';

describe('Wake on LAN fields', () => {
	it('sends to an address in any usual notation', () => {
		for (const v of ['AA-BB-CC-DD-EE-01', 'aabb.ccdd.ee01', 'aabbccddee01'])
			expect(normalizeMac(v), v).toBe('aa:bb:cc:dd:ee:01');
		for (const v of ['aa:bb', 'ff:ff:ff:ff:ff:ff', '00:00:00:00:00:00', 'gg:bb:cc:dd:ee:01'])
			expect(macValidator(v), v).toBe('wol.mac_invalid');
		for (const v of ['', 'aa:bb:cc:dd', 'AABBCCDDEEFF', '192.168.1.10'])
			expect(passwordValidator(v), v).toBeNull();
		expect(passwordValidator('AABBCC')).toBe('wol.password_invalid');
	});

	it("saves only what etherwake's init script can use at boot", () => {
		expect(savedMac('AA:BB:CC:DD:EE:01')).toBeNull();
		for (const v of ['AA-BB-CC-DD-EE-01', 'aabbccddee01'])
			expect(savedMac(v), v).toBe('wol.mac_invalid');
		for (const v of ['AABBCCDD', 'aabbccddeeff']) expect(savedPassword(v), v).toBeNull();
		for (const v of ['aa:bb:cc:dd:ee:ff', '192.168.1.10', 'AABBCCDDEE'])
			expect(savedPassword(v), v).toBe('wol.password_saved_invalid');
	});
});
