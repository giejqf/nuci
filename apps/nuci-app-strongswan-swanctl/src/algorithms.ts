// SPDX-License-Identifier: Apache-2.0
//
// Algorithms as strongSwan names them in proposals, the most sensible first.

/** Encryption that includes the integrity check: no separate hash. */
export const AEAD = [
	...['aes256gcm128', 'aes192gcm128', 'aes128gcm128', 'chacha20poly1305'],
	...['aes256ccm128', 'aes192ccm128', 'aes128ccm128', 'aes256gcm96', 'aes192gcm96'],
	...['aes128gcm96', 'aes256gmac', 'aes192gmac', 'aes128gmac'],
];

export const CIPHERS = [
	...['aes256', 'aes192', 'aes128', 'aes256ctr', 'aes192ctr', 'aes128ctr'],
	...['camellia256', 'camellia192', 'camellia128', '3des'],
	...['blowfish256', 'blowfish192', 'blowfish128', 'cast128', 'null'],
];

export const HASHES = [
	...['sha256', 'sha384', 'sha512', 'aesxcbc', 'aescmac', 'sha256_96'],
	...['sha1', 'sha1_160', 'md5', 'md5_128'],
];

export const GROUPS = [
	...['curve25519', 'curve448', 'ecp256', 'ecp384', 'ecp521'],
	...['modp2048', 'modp3072', 'modp4096', 'modp6144', 'modp8192'],
	...['ecp256bp', 'ecp384bp', 'ecp512bp', 'modp1536', 'modp1024', 'modp768'],
];

export const PRFS = [
	...['prfsha256', 'prfsha384', 'prfsha512', 'prfaesxcbc', 'prfaescmac', 'prfsha1', 'prfmd5'],
];

const INSECURE =
	/^(3des|cast128|blowfish\d+|null|md5(_128)?|sha1(_160)?|modp(768|1024|1536)|prf(md5|sha1))$/;

export const isAead = (name: string) => AEAD.includes(name);
export const isInsecure = (name: string) => INSECURE.test(name);

/** Plugins that implement an algorithm; the first is the usual package. */
const PLUGINS: [RegExp, string[]][] = [
	[/^aes\d+gcm/, ['gcm', 'openssl']],
	[/^aes\d+ccm/, ['ccm', 'openssl']],
	[/^aes\d+ctr$/, ['ctr', 'openssl']],
	[/^aes\d+$/, ['aes', 'openssl']],
	[/^chacha20poly1305$/, ['chapoly', 'openssl']],
	[/^3des$/, ['des', 'openssl']],
	[/^blowfish/, ['blowfish', 'openssl']],
	[/^(camellia|cast)/, ['openssl']],
	[/^(prf)?sha1/, ['sha1', 'openssl']],
	[/^(prf)?sha(256|384|512)/, ['sha2', 'openssl']],
	[/^(prf)?md5/, ['md5', 'openssl']],
	[/^(prf)?aesxcbc$/, ['xcbc']],
	[/^(prf)?aescmac$/, ['cmac']],
	[/^curve25519$/, ['curve25519', 'openssl']],
	[/^(curve448|ecp)/, ['openssl']],
	[/^modp/, ['gmp', 'openssl']],
];

export interface Proposal {
	/** For tunnels (ESP); otherwise for the connection itself (IKE). */
	esp: boolean;
	encryption: string;
	hash: string;
	group: string;
	prf: string;
}

/** Packages a proposal still needs: a connection that uses one of them fails without it. */
export function missingPackages(p: Proposal, installed: string[]): string[] {
	// The kernel encrypts the tunnels; strongSwan only agrees on their keys.
	const used = p.esp ? [p.group] : [p.encryption, p.hash, p.group, p.prf];
	return [
		...new Set(
			used.flatMap((name) => {
				const plugins = PLUGINS.find(([pattern]) => pattern.test(name))?.[1];
				return !name || !plugins || plugins.some((x) => installed.includes(x))
					? []
					: [`strongswan-mod-${plugins[0]}`];
			}),
		),
	];
}
