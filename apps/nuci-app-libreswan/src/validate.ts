// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import raw from '../root/usr/share/nuci/libreswan/schema.json';
export type Group = 'globals' | 'crypto_proposal' | 'tunnel';
export interface Field {
	group: string;
	key: string;
	kind: string;
	default: string | string[];
	options?: string[];
	required?: boolean;
	max?: number;
}
export interface Row {
	id: string;
	group: string;
	values: Record<string, string | string[]>;
}
export const schema: Field[] = raw;
export const listKinds = ['choices', 'references', 'private', 'subnets'];
export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/) : []);
export const nameOk = (s: string) => /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(s) && s.trim() === s;
export const flag = (s: string) =>
	['1', 'true', 'yes', 'on', 'enabled'].includes(s)
		? '1'
		: ['0', 'false', 'no', 'off', 'disabled'].includes(s)
			? '0'
			: s;
export function valueOf(f: Field, value: unknown): string {
	if (value === null || value === undefined || value === '') value = f.default;
	if (Array.isArray(value)) return value.join('\n');
	const s = String(value);
	if (f.kind === 'flag') return flag(s);
	if (f.key === 'debug' && ['0', '1'].includes(flag(s))) return flag(s) === '1' ? 'all' : 'none';
	return s;
}
const scalar = (s: string) =>
	new TextEncoder().encode(s).length <= 256 &&
	Array.from(s).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127) &&
	!s.includes('"') &&
	!s.includes('\\');
const ip = (s: string) => !!s && validators.ipaddr(s) === null;
function cidr(s: string, v4 = false): boolean {
	const a = s.split('/');
	return (
		a.length <= 2 &&
		ip(a[0]!) &&
		(!v4 || !a[0]!.includes(':')) &&
		(a.length === 1 ||
			(/^(0|[1-9]\d{0,2})$/.test(a[1]!) && Number(a[1]) <= (a[0]!.includes(':') ? 128 : 32)))
	);
}
export function fieldOk(f: Field, s: string): boolean {
	if (listKinds.includes(f.kind)) {
		const list = words(s);
		return (
			list.length <= (f.kind === 'references' ? 8 : 16) &&
			(!f.required || list.length > 0) &&
			list.every((v) =>
				f.kind === 'choices'
					? !!f.options?.includes(v)
					: f.kind === 'references'
						? nameOk(v)
						: f.kind === 'private'
							? cidr(v.startsWith('!') ? v.slice(1) : v, true)
							: cidr(v),
			)
		);
	}
	if (!s) return !f.required;
	if (!scalar(s)) return false;
	if (f.kind === 'flag') return ['0', '1'].includes(flag(s));
	if (f.kind === 'enum') return !!f.options?.includes(s);
	if (f.kind === 'uint') return /^(0|[1-9]\d{0,9})$/.test(s) && Number(s) <= f.max!;
	if (f.kind === 'duration') return /^[1-9]\d{0,5}[smhd]$/.test(s);
	if (f.kind === 'ip') return ip(s);
	if (f.kind === 'ipv4') return ip(s) && !s.includes(':');
	if (['interface', 'binding'].includes(f.kind))
		return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/.test(s);
	if (f.kind === 'identity') return /^[A-Za-z0-9_.:@%+-]+$/.test(s);
	if (f.kind === 'endpoint')
		return (
			/^[A-Za-z0-9_.:@%+-]+$/.test(s) &&
			(s.startsWith('%') || ip(s) || /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(s))
		);
	return f.kind === 'secret' && s.length >= 8;
}
export function rowOf(id: string, group: string, values: Record<string, string>): Row {
	return {
		id,
		group,
		values: Object.fromEntries(
			schema
				.filter((f) => f.group === group)
				.map((f) => [
					f.key,
					listKinds.includes(f.kind) ? words(values[f.key] ?? '') : (values[f.key] ?? ''),
				]),
		),
	};
}
export function validate(
	id: string,
	group: string,
	values: Record<string, string>,
	rows: Row[],
	bindings: string[],
): string | null {
	if (!nameOk(id)) return 'id';
	for (const f of schema.filter((f) => f.group === group))
		if (!fieldOk(f, values[f.key] ?? '')) return f.key;
	if (group === 'tunnel') {
		if (values.authby === 'secret' && !values.psk) return 'psk';
		if (!values.left && !values.left_interface) return 'left';
		if (values.auto === 'start' && ['%any', '0.0.0.0', '::'].includes(values.right ?? ''))
			return 'right';
		if (values.left === '%defaultroute' && values.right === '%defaultroute') return 'right';
		if (values.interface && !bindings.includes(values.interface)) return 'interface';
		for (const key of ['ike', 'phase2alg'])
			for (const ref of words(values[key] ?? ''))
				if (!rows.some((r) => r.group === 'crypto_proposal' && r.id === ref)) return key;
		if (words(values.phase2alg ?? '').length > 1) return 'phase2alg';
		for (const ref of words(values.ike ?? '')) {
			const p = rows.find((r) => r.group === 'crypto_proposal' && r.id === ref);
			if (
				p &&
				['encryption_algorithm', 'hash_algorithm', 'dh_group'].some(
					(k) => (p.values[k] as string[]).length !== 1,
				)
			)
				return 'ike';
		}
		if (
			values.ikev2 === '0' &&
			Number(values.dpddelay) > 0 &&
			Number(values.dpdtimeout) <= Number(values.dpddelay)
		)
			return 'dpdtimeout';
	}
	if (
		group === 'crypto_proposal' &&
		rows.some((r) => r.group === 'tunnel' && (r.values.ike as string[]).includes(id))
	)
		for (const key of ['encryption_algorithm', 'hash_algorithm', 'dh_group'])
			if (words(values[key] ?? '').length !== 1) return key;
	return null;
}
