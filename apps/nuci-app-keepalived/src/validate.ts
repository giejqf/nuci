// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import raw from '../root/usr/share/nuci/keepalived-schema.json';
export interface Field {
	key: string;
	kind: string;
	min?: number;
	max?: number;
	choices?: string[];
	ref?: string;
	required?: boolean;
}
export const schema: Record<string, Field[]> = raw;
export const kinds = Object.keys(schema);
export type Values = Record<string, string | string[]>;
export const token = (s: string) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(s);
export const ip = (s: string) =>
	!!s && (validators.ipv4(s) === null || validators.ipv6(s) === null);
export function fieldOk(f: Field, value: string | string[]): boolean {
	if (Array.isArray(value))
		return (
			f.kind === 'list' &&
			value.length <= 64 &&
			(!f.required || value.length > 0) &&
			value.every((v) =>
				fieldOk(
					{
						...f,
						kind: f.ref ? 'token' : f.key === 'notification_email' ? 'email' : 'path',
						required: true,
					},
					v,
				),
			)
		);
	const v = value;
	if (!v) return !f.required;
	if (v.length > 2048 || /[\0\r\n{}"\\;#]/.test(v)) return false;
	if (f.kind === 'bool') return ['0', '1'].includes(v);
	if (f.kind === 'flag') return v === '1';
	if (f.kind === 'enum') return f.choices?.includes(v) ?? false;
	if (f.kind === 'int' || f.kind === 'float')
		return (
			(f.kind === 'int' ? /^-?(0|[1-9]\d*)$/ : /^(0|[1-9]\d*)(\.\d+)?$/).test(v) &&
			Number(v) >= f.min! &&
			Number(v) <= f.max!
		);
	if (['ip', 'ipv4', 'ipv6', 'cidr'].includes(f.kind)) {
		const p = v.split('/');
		return (
			p.length <= (f.kind === 'cidr' ? 2 : 1) &&
			ip(p[0]!) &&
			(f.kind !== 'ipv4' || !p[0]!.includes(':')) &&
			(f.kind !== 'ipv6' || p[0]!.includes(':')) &&
			(p.length === 1 ||
				(/^\d{1,3}$/.test(p[1]!) && Number(p[1]) <= (p[0]!.includes(':') ? 128 : 32)))
		);
	}
	if (f.kind === 'device') return /^[A-Za-z0-9_][A-Za-z0-9_.:@-]{0,14}$/.test(v);
	if (f.kind === 'path')
		return /^\/[A-Za-z0-9_./-]+$/.test(v) && !v.split('/').some((x) => x === '.' || x === '..');
	if (f.kind === 'label') return /^[A-Za-z0-9_]{1,4}$/.test(v);
	if (f.kind === 'password') return /^[!-~]{1,8}$/.test(v);
	if (f.kind === 'email') return /^[A-Za-z0-9_.+@-]+@[A-Za-z0-9.-]+$/.test(v);
	if (f.kind === 'host') return ip(v) || /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(v);
	if (f.kind === 'digest') return /^[0-9a-fA-F]{32}$/.test(v);
	if (f.kind === 'mark') return /^(0x)?[0-9a-fA-F]{1,8}$/.test(v);
	if (f.kind === 'urlpath') return /^\/[!-~]*$/.test(v);
	if (f.kind === 'publickey')
		return /^(ssh-(rsa|ed25519)|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+/]+={0,2}( [A-Za-z0-9_.@-]+)?$/.test(
			v,
		);
	return token(v);
}
export function validate(kind: string, values: Values): string | null {
	for (const f of schema[kind] ?? [])
		if (!fieldOk(f, values[f.key] ?? (f.kind === 'list' ? [] : ''))) return f.key;
	if (kind === 'vrrp_instance' && values.auth_type && !values.auth_pass) return 'auth_pass';
	if (kind === 'vrrp_instance' && values.accept && values.no_accept) return 'accept';
	if (kind === 'peer' && values.sync === '1' && (!values.sync_mode || !values.sync_dir))
		return 'sync_mode';
	if (kind === 'peer' && values.sync === '1' && values.sync_mode === 'send' && !values.ssh_key)
		return 'ssh_key';
	return null;
}
