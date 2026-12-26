// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';
import raw from '../root/usr/share/nuci/basicstation/schema.json';

export type Group = 'station' | 'auth' | 'sx130x' | 'rfconf' | 'rssitcomp' | 'txlut';
export interface Field {
	group: string;
	key: string;
	kind: string;
	default: string;
	options?: string[];
	min?: number;
	max?: number;
	required?: boolean;
}
type Section = { '.name': string; usedBy?: unknown };

/** The native settings, shared with the checks on the router. */
export const fields: Field[] = raw;
export const MAX_FILE = 16384;
/** The concentrator has 16 rows for the gain table of each radio. */
export const MAX_GAIN_ROWS = 16;

const { hostname, integer, ipv4, ipv6 } = validators;
const bytes = (s: string) => new TextEncoder().encode(s).length;

export const list = (v: unknown): string[] =>
	Array.isArray(v)
		? v.map(String)
		: String(v ?? '')
				.split(/\s+/)
				.filter(Boolean);

export function privateKey(s: string): boolean {
	const m =
		/^-----BEGIN ((?:RSA |EC )?PRIVATE KEY)-----\s+[A-Za-z0-9+/=\s]+-----END ((?:RSA |EC )?PRIVATE KEY)-----\s*$/.exec(
			s,
		);
	return bytes(s) <= MAX_FILE && !!m && m[1] === m[2];
}

/** The router looks into the certificates; this only catches a wrong file early. */
export const certificates = (s: string): boolean =>
	bytes(s) <= MAX_FILE &&
	/^\s*(-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*)+$/.test(s);

const host: Validator = (v) =>
	v === '' ||
	!ipv4(v) ||
	!hostname(v) ||
	(/^\[.*\]$/.test(v) && v.length > 2 && !ipv6(v.slice(1, -1)))
		? null
		: 'bst.err_host';

const path =
	(pattern: RegExp, key: string): Validator =>
	(v) =>
		v === '' || (v.length <= 255 && pattern.test(v) && !v.split('/').includes('..'))
			? null
			: key;

const decimal =
	(min: number, max: number): Validator =>
	(v) =>
		v === '' || (/^-?\d+(\.\d+)?$/.test(v) && Number(v) >= min && Number(v) <= max)
			? null
			: 'bst.err_number';

/** Header text, stored as it is in the credential file. */
const token: Validator = (v) =>
	bytes(v) <= 8192 && !/[\\\p{Cc}]/u.test(v) ? null : 'bst.err_token';

export function validatorOf(f: Field): Validator | undefined {
	switch (f.kind) {
		case 'uint':
			return integer(f.min, f.max);
		case 'float':
			return decimal(f.min ?? -Infinity, f.max ?? Infinity);
		case 'host':
			return host;
		case 'devicepath':
			return path(/^\/dev\/[A-Za-z0-9_./:-]+$/, 'bst.err_device');
		case 'certificate':
			return path(/^\/[A-Za-z0-9_./-]+$/, 'bst.err_path');
		case 'token':
			return token;
	}
}

/** Sections refer to profiles by name; the native init script matches them as substrings. */
export const profileName =
	(others: string[]): Validator =>
	(v) =>
		!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(v)
			? 'bst.err_name'
			: others.some((o) => o !== v && (o.includes(v) || v.includes(o)))
				? 'bst.err_overlap'
				: null;

/** The settings that a server's authentication mode needs. */
export function needs(mode: string): string[] {
	switch (mode) {
		case 'server':
			return ['trust'];
		case 'serverAndClient':
			return ['trust', 'crt', 'key'];
		case 'serverAndClientToken':
			return ['trust', 'token'];
		default:
			return [];
	}
}

/** Radio profiles whose gain table would get more rows than the hardware has. */
export function gainRowsFull(id: string, chosen: string[], rows: Section[]): boolean {
	const others = rows.filter((r) => r['.name'] !== id);
	return chosen.some(
		(profile) => others.filter((r) => list(r.usedBy).includes(profile)).length >= MAX_GAIN_ROWS,
	);
}
