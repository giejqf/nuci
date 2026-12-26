// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';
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
/** Options with an explanation in the catalog (lswan.hint_<option>). */
export const HINTS = [
	'auto',
	'authby',
	'dh_group',
	'dpddelay',
	'encryption_algorithm',
	'hash_algorithm',
	'ike',
	'interface',
	'left',
	'leftid',
	'left_interface',
	'leftsubnets',
	'listen_interface',
	'nflog',
	'nflog_all',
	'phase2alg',
	'psk',
	'right',
	'rightid',
	'rightsubnets',
	'uniqueids',
	'virtual_private',
];
export const LIMITS = { tunnel: 32, crypto_proposal: 64 };
const ALGORITHMS = ['encryption_algorithm', 'hash_algorithm', 'dh_group'];

/** The rule of one value for the form; the message says what fits. */
export const check =
	(f: Field): Validator =>
	(v) =>
		fieldOk({ ...f, required: false }, v)
			? null
			: `lswan.err_${f.kind === 'uint' ? (f.max === 65535 ? 'group' : 'seconds') : f.kind}`;
export const checkList =
	(f: Field) =>
	(v: string[]): string | null =>
		fieldOk(f, v.join('\n')) ? null : `lswan.err_${f.kind}`;

/** What is wrong between the values of one section and the others, as an i18n key. */
export function conflict(row: Row, all: Row[], bindings: string[]): string | null {
	const code = conflictCode(row, all, bindings);
	return code && `lswan.issue_${code}`;
}
function conflictCode(row: Row, all: Row[], bindings: string[]): string | null {
	const rows = all.filter((r) => r.group !== row.group || r.id !== row.id);
	const list = (key: string, from = row) => from.values[key] as string[];
	const text = (key: string) => String(row.values[key] ?? '');
	const single = (r: Row) => ALGORITHMS.every((key) => list(key, r).length === 1);
	const proposal = (id: string) => rows.find((r) => r.group === 'crypto_proposal' && r.id === id);
	if (row.group === 'crypto_proposal')
		return !single(row) &&
			rows.some((r) => r.group === 'tunnel' && list('ike', r).includes(row.id))
			? 'ike_single'
			: null;
	if (row.group !== 'tunnel') return null;
	if (text('authby') === 'secret' && !text('psk')) return 'psk';
	if (!text('left') && !text('left_interface')) return 'left';
	if (text('auto') === 'start' && ['%any', '0.0.0.0', '::'].includes(text('right')))
		return 'wildcard';
	if (text('left') === '%defaultroute' && text('right') === '%defaultroute')
		return 'default_route';
	if (text('interface') && !bindings.includes(text('interface'))) return 'binding';
	if ([...list('ike'), ...list('phase2alg')].some((id) => !proposal(id))) return 'reference';
	if (list('phase2alg').length > 1) return 'phase2_single';
	if (list('ike').some((id) => !single(proposal(id)!))) return 'ike_single';
	if (
		flag(text('ikev2')) === '0' &&
		Number(text('dpddelay')) > 0 &&
		Number(text('dpdtimeout')) <= Number(text('dpddelay'))
	)
		return 'ordering';
	const pairs = (r: Row) =>
		Math.max(1, list('leftsubnets', r).length) * Math.max(1, list('rightsubnets', r).length);
	const tunnels = [row, ...rows.filter((r) => r.group === 'tunnel')];
	return tunnels.reduce((n, r) => n + pairs(r), 0) > 512 ? 'pairs' : null;
}
