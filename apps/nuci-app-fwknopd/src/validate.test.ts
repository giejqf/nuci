// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { addresses, device, key, ports } from './validate';
describe('fwknopd native fields', () => {
	it('accepts native IPv4 and exact ports while rejecting unsupported CIDR zero and port ranges', () => {
		expect(addresses('192.0.2.0/24,198.51.100.1', true)).toBeNull();
		expect(addresses('ANY', true)).toBeNull();
		for (const v of ['::1', '127.01.0.1', '0.0.0.0/0', '192.0.2.1/33'])
			expect(addresses(v, true)).not.toBeNull();
		expect(ports('tcp/22,udp/62201')).toBeNull();
		for (const v of ['tcp/0', 'tcp/65536', 'tcp/20-30', 'tcp/22\nKEY injection'])
			expect(ports(v)).not.toBeNull();
	});
	it('checks the capture device', () => {
		for (const v of ['', 'eth0.2', 'pppoe-wan']) expect(device(v)).toBeNull();
		for (const v of ['../tmp', 'a-very-long-device', 'eth0\n'])
			expect(device(v)).toBe('fwknopd.invalid_interface');
	});
	it('checks canonical encoding, byte bounds and native comment delimiters for keys', () => {
		expect(key(btoa('0123456789abcdef0123456789abcdef'), true, false)).toBeNull();
		expect(key('a'.repeat(64), false, true)).toBeNull();
		for (const v of ['CHANGEME', '__CHANGEME__'])
			expect(key(v, false, false)).toBe('fwknopd.placeholder_key');
		for (const v of ['a;b', '', 'new\nline', 'a b', 'a'.repeat(33)])
			expect(key(v, false, false)).toBe('fwknopd.invalid_key');
		expect(key('a'.repeat(129), false, true)).toBe('fwknopd.invalid_hmac');
		expect(key('***', true, false)).not.toBeNull();
		expect(key(btoa('a'.repeat(64)), true, false)).not.toBeNull();
	});
});
