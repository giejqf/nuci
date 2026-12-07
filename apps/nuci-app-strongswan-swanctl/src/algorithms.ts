// SPDX-License-Identifier: Apache-2.0

export const ENCRYPTION_ALGS = [
	'aes256',
	'aes192',
	'aes128',
	'aes256ctr',
	'aes192ctr',
	'aes128ctr',
	'camellia256',
	'camellia192',
	'camellia128',
	'3des',
	'blowfish256',
	'blowfish192',
	'blowfish128',
	'cast128',
	'null',
] as const;

export const AEAD_ALGS = [
	'aes256gcm128',
	'aes192gcm128',
	'aes128gcm128',
	'aes256gcm96',
	'aes192gcm96',
	'aes128gcm96',
	'chacha20poly1305',
	'aes256ccm128',
	'aes192ccm128',
	'aes128ccm128',
	'aes256gmac',
	'aes192gmac',
	'aes128gmac',
] as const;

export const HASH_ALGS = [
	'sha512',
	'sha384',
	'sha256',
	'aesxcbc',
	'aescmac',
	'sha256_96',
	'sha1',
	'sha1_160',
	'md5',
	'md5_128',
] as const;

export const DH_GROUPS = [
	'curve25519',
	'curve448',
	'ecp384',
	'ecp256',
	'ecp521',
	'modp4096',
	'modp3072',
	'modp2048',
	'modp6144',
	'modp8192',
	'ecp256bp',
	'ecp384bp',
	'ecp512bp',
	'modp1536',
	'modp1024',
	'modp768',
] as const;

export const PRF_ALGS = [
	'prfsha512',
	'prfsha384',
	'prfsha256',
	'prfaesxcbc',
	'prfaescmac',
	'prfsha1',
	'prfmd5',
] as const;

const INSECURE = new Set<string>([
	'3des',
	'cast128',
	'blowfish128',
	'blowfish192',
	'blowfish256',
	'null',
	'md5',
	'md5_128',
	'sha1',
	'sha1_160',
	'modp768',
	'modp1024',
	'modp1536',
	'prfmd5',
	'prfsha1',
]);

const AEAD_SET = new Set<string>(AEAD_ALGS);
const TIME_RE = /^\d+[smhd]$/;
const SECTION_RE = /^[A-Za-z0-9_]{1,15}$/;

export function isInsecureAlg(alg: string): boolean {
	return INSECURE.has(alg);
}

export function isAeadAlg(alg: string): boolean {
	return AEAD_SET.has(alg);
}

export function algLabel(alg: string): string {
	return isInsecureAlg(alg) ? `${alg}*` : alg;
}

export function validateDuration(value: string): boolean {
	const v = value.trim();
	return v === '' || TIME_RE.test(v);
}

export function validateSectionName(
	value: string,
	existing: string[],
): 'empty' | 'invalid' | 'duplicate' | null {
	const v = value.trim();
	if (!v) return 'empty';
	if (!SECTION_RE.test(v)) return 'invalid';
	if (existing.includes(v)) return 'duplicate';
	return null;
}

export function parseCsvList(raw: string): string[] {
	return raw
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function formatCsvList(val: unknown): string {
	if (Array.isArray(val)) return val.map(String).join(', ');
	if (typeof val === 'string') return val;
	return '';
}
