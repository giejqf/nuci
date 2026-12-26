// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	AEAD,
	CIPHERS,
	GROUPS,
	HASHES,
	isAead,
	isInsecure,
	missingPackages,
	PRFS,
} from './algorithms';
import {
	attempts,
	duration,
	fileName,
	gateway,
	identity,
	interfaceId,
	presharedKey,
	script,
} from './validate';

const ike = {
	esp: false,
	encryption: 'aes256gcm128',
	hash: '',
	group: 'curve25519',
	prf: 'prfsha384',
};

describe('strongSwan proposals', () => {
	it('knows which ciphers bring their own integrity check, and which are broken', () => {
		expect(isAead('aes256gcm128')).toBe(true);
		expect(isAead('aes256')).toBe(false);
		for (const name of ['3des', 'md5', 'sha1_160', 'modp1024', 'prfsha1', 'null'])
			expect(isInsecure(name)).toBe(true);
		for (const name of ['aes256', 'sha256', 'modp2048', 'prfsha256'])
			expect(isInsecure(name)).toBe(false);
	});

	it('names the packages that are missing for a proposal', () => {
		const installed = ['aes', 'gcm', 'sha2', 'curve25519', 'gmp'];
		expect(missingPackages(ike, installed)).toEqual([]);
		expect(missingPackages({ ...ike, group: 'ecp384' }, installed)).toEqual([
			'strongswan-mod-openssl',
		]);
		expect(
			missingPackages({ ...ike, encryption: 'chacha20poly1305', prf: 'prfmd5' }, installed),
		).toEqual(['strongswan-mod-chapoly', 'strongswan-mod-md5']);
		// The kernel does the encryption of a tunnel.
		expect(
			missingPackages({ ...ike, esp: true, encryption: 'chacha20poly1305' }, installed),
		).toEqual([]);
		expect(missingPackages({ ...ike, group: 'ecp384' }, ['openssl'])).toEqual([]);
	});

	it('assigns every offered algorithm to a package', () => {
		const offered = [...AEAD, ...CIPHERS, ...HASHES, ...GROUPS, ...PRFS];
		const unknown = offered.filter(
			(name) =>
				missingPackages({ esp: true, encryption: '', hash: '', group: name, prf: '' }, [])
					.length === 0,
		);
		// "null" does nothing; GMAC exists for tunnels only.
		expect(unknown.filter((name) => name !== 'null' && !name.endsWith('gmac'))).toEqual([]);
	});
});

describe('strongSwan settings', () => {
	it('refuses a key that swanctl.conf would cut short, and accepts other characters', () => {
		// Verified against a second strongSwan with this key.
		expect(presharedKey('a=b:c,d;e$f%g&h*i(j)!k@l/m+n~p?q|r<s>t[u]^v_-`w')).toBeNull();
		for (const v of ['a b', 'abc#def', 'a{b', 'a}b', 'a"b', 'a\\b', 'a\nb', 'schlüssel'])
			expect(presharedKey(v)).toBe('app.strongswan.err_key');
		expect(presharedKey('0x00ff')).toBeNull();
		expect(presharedKey('0xsecret')).toBe('app.strongswan.err_key_hex');
		expect(presharedKey('0sTnVDSSBrZXk=')).toBeNull();
		expect(presharedKey('0secret')).toBe('app.strongswan.err_key_base64');
	});

	it('checks identities, gateways and names', () => {
		for (const v of ['', 'hq.example.org', 'admin@example.org', 'C=CH, O=Example, CN=hq'])
			expect(identity(v)).toBeNull();
		for (const v of ['a"b', 'a\nb', ' a', 'x{']) expect(identity(v)).not.toBeNull();
		for (const v of ['any', '%any', '203.0.113.7', '2001:db8::7', 'vpn.example.org'])
			expect(gateway(v)).toBeNull();
		for (const v of ['vpn example', 'a/b', 'x\ny']) expect(gateway(v)).not.toBeNull();
		expect(fileName('router.pem')).toBeNull();
		for (const v of ['/etc/x.pem', '../x', 'a b']) expect(fileName(v)).not.toBeNull();
		expect(script('/etc/swanctl/updown.sh')).toBeNull();
		for (const v of ['updown.sh', '/etc/a;b', '/etc/../x']) expect(script(v)).not.toBeNull();
	});

	it('checks times and numbers', () => {
		for (const v of ['', '30s', '4h', '1d']) expect(duration(v)).toBeNull();
		for (const v of ['30', '1w', '1h30m']) expect(duration(v)).not.toBeNull();
		for (const v of ['3', '%forever']) expect(attempts(v)).toBeNull();
		expect(attempts('0')).not.toBeNull();
		for (const v of ['', '42', '0x2a', '%unique']) expect(interfaceId(v)).toBeNull();
		for (const v of ['-1', '4294967296', 'abc']) expect(interfaceId(v)).not.toBeNull();
	});
});
