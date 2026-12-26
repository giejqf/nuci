// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { freeAddress, freePort, hostError, nameError } from './tunnels';

describe('suggestions for a new tunnel', () => {
	it('skips used ports and networks', () => {
		expect(freePort([])).toBe('51820');
		expect(freePort(['51820', '51821', ''])).toBe('51822');
		expect(freeAddress([])).toBe('10.9.0.1/24');
		expect(freeAddress(['10.9.0.1/24', '10.9.1.7/32', 'fd00::1/64'])).toBe('10.9.2.1/24');
	});
});

describe('checks', () => {
	it('interface names', () => {
		const taken = (n: string) => n === 'lan';
		expect(nameError('wg0', taken)).toBeNull();
		expect(nameError('', taken)).toBe('validate.required');
		expect(nameError('lan', taken)).toBe('wireguard.name_exists');
		for (const n of ['wg-0', 'a b', 'x'.repeat(16)])
			expect(nameError(n, taken), n).toBe('wireguard.name_invalid');
	});
	it('peer endpoints', () => {
		for (const h of ['', 'vpn.example.net', '192.0.2.1', '2001:db8::1', '::ffff:192.0.2.1'])
			expect(hostError(h), h).toBeNull();
		for (const h of ['vpn.example.net:51820', 'a b', 'x;reboot', '1:2', '-x.example', 'a_b'])
			expect(hostError(h), h).toBe('wireguard.host_invalid');
	});
});
