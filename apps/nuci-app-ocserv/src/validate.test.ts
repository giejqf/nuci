// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import * as v from './validate';

describe('ocserv settings', () => {
	it('accepts masks that fit the address', () => {
		for (const ok of ['', '255.255.255.0', '255.255.255.192']) expect(v.netmask(ok)).toBeNull();
		for (const bad of ['255.0.255.0', '24', '255.255.255.256'])
			expect(v.netmask(bad)).toBe('ocserv.err_netmask');
		expect(v.routeMask('10.0.0.0')('255.255.0.0')).toBeNull();
		expect(v.routeMask('10.0.0.0')('16')).toBeNull();
		expect(v.routeMask('10.0.0.0')('64')).toBe('ocserv.err_mask');
		expect(v.routeMask('fd00::')('64')).toBeNull();
		expect(v.routeMask('fd00::')('255.255.0.0')).toBe('ocserv.err_prefix6');
	});

	it('accepts account names that ocpasswd takes', () => {
		for (const ok of ['alice', 'a.b_c-1', '_x', 'alice@example.org'])
			expect(v.username(ok)).toBeNull();
		for (const bad of ['-c', 'a b', 'a:b', 'a\nb', 'x'.repeat(65)])
			expect(v.username(bad)).toBe('ocserv.err_user');
		expect(v.group('staff')).toBeNull();
		expect(v.group('a:b')).toBe('ocserv.err_group');
		expect(v.password('correct horse')).toBeNull();
		expect(v.password('a\nb')).toBe('ocserv.err_password');
	});

	it('keeps paths inside what the generated file can hold', () => {
		expect(v.path('/etc/ocserv/server-cert.pem')).toBeNull();
		for (const bad of ['cert.pem', '/etc/../x', '/etc/a b', '/etc/a~b'])
			expect(v.path(bad)).toBe('ocserv.err_path');
	});

	it('recognises hashed passwords and shortens cipher suites', () => {
		expect(v.isCryptHash('$6$salt$abc')).toBe(true);
		expect(v.isCryptHash('$ecret')).toBe(false);
		expect(
			v.shortCipher('(TLS1.3)-(ECDHE-SECP256R1)-(RSA-PSS-RSAE-SHA256)-(AES-256-GCM)'),
		).toBe('TLS1.3, AES-256-GCM');
		expect(v.shortCipher('')).toBe('');
	});
});
