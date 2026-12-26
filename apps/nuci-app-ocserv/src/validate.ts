// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;
const USER_RE = /^[A-Za-z0-9_][A-Za-z0-9._@-]{0,63}$/;
const { ipv4, integer } = validators;

const check =
	(ok: (v: string) => boolean, key: string): Validator =>
	(v) =>
		v === '' || ok(v) ? null : key;

/** The init script writes these into the generated files unquoted. */
export const path = check(
	(v) => /^\/[A-Za-z0-9._/+-]{1,255}$/.test(v) && !v.includes('..'),
	'ocserv.err_path',
);
/** A leading dash would be read as an option by ocpasswd. */
export const username = check((v) => USER_RE.test(v), 'ocserv.err_user');
export const group = check((v) => NAME_RE.test(v), 'ocserv.err_group');
export const password = check((v) => v.length <= 128 && !/[\0\r\n]/.test(v), 'ocserv.err_password');

const contiguous = (mask: string): boolean => {
	const bits = mask
		.split('.')
		.map((n) => Number(n).toString(2).padStart(8, '0'))
		.join('');
	return /^1*0*$/.test(bits);
};

export const netmask = check((v) => ipv4(v) === null && contiguous(v), 'ocserv.err_netmask');

/** A netmask or a prefix length that fits the route's address. */
export const routeMask = (address: string): Validator =>
	address.includes(':')
		? check((v) => integer(0, 128)(v) === null, 'ocserv.err_prefix6')
		: check((v) => netmask(v) === null || integer(0, 32)(v) === null, 'ocserv.err_mask');

/** Already hashed (crypt format), e.g. copied from another router. */
export const isCryptHash = (v: string): boolean => /^\$[0-9a-zA-Z]+\$/.test(v.trim());

/** "(TLS1.3)-(ECDHE-SECP256R1)-(RSA-PSS-RSAE-SHA256)-(AES-256-GCM)" → "TLS1.3, AES-256-GCM" */
export function shortCipher(suite: string): string {
	const parts = [...suite.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]!);
	return parts.length > 2 ? `${parts[0]}, ${parts.at(-1)}` : suite;
}

/** uci booleans as the init script compares them. */
export const isOn = (v: string): boolean => v === '1';
