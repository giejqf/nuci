// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';
import raw from './fields.json';
export type Kind = 'general' | 'interface' | 'filter';
export interface Field {
	key: string;
	label: string;
	kind: string;
	min?: number;
	max?: number;
	choices?: string[];
}
export const fields: Record<Kind, Field[]> = raw;
export const kinds: Kind[] = ['general', 'interface', 'filter'];
export const deviceOk = (v: string) => /^[A-Za-z0-9_][A-Za-z0-9_.:@-]{0,31}$/.test(v);
export const ipOk = (v: string) =>
	!!v && (validators.ipv4(v) === null || validators.ipv6(v) === null);
const uint = (v: string, lo: number, hi: number) =>
	/^\d+$/.test(v) && Number(v) >= lo && Number(v) <= hi;
const prefix = (v: string) => {
	const p = v.split('/');
	return p.length === 2 && ipOk(p[0]!) && uint(p[1]!, 0, p[0]!.includes(':') ? 128 : 32);
};
const id = (v: string) =>
	/^([\da-f]{2}:){5}[\da-f]{2}$/i.test(v) || /^([\da-f]{2}:){7}[\da-f]{2}$/i.test(v);
export function actionOk(v: string, kind: string) {
	const parts = v.trim().split(/\s+/),
		seen = new Set<string>();
	for (let i = 0; i < parts.length; i++) {
		const k = parts[i]!;
		if (seen.has(k)) return false;
		seen.add(k);
		if (k === 'allow' || k === 'deny') {
			if (parts.length !== 1) return false;
			continue;
		}
		const value = parts[++i] ?? '';
		if (k === 'metric') {
			if (!uint(value, 0, 65535)) return false;
		} else if (k === 'src-prefix') {
			if (kind !== 'redistribute' || !prefix(value)) return false;
		} else if (k === 'table') {
			if (kind !== 'install' || !uint(value, 1, 255)) return false;
		} else if (k === 'pref-src') {
			if (kind !== 'install' || !ipOk(value)) return false;
		} else return false;
	}
	return seen.size > 0;
}
export function fieldOk(f: Field, v: string | string[], filterType: string) {
	if (v === '' || (Array.isArray(v) && v.length === 0)) return true;
	if (f.kind === 'tables')
		return Array.isArray(v) && v.length <= 32 && v.every((n) => uint(n, 1, 255));
	if (typeof v !== 'string' || v.length > 1024 || /[\0\r\n]/.test(v)) return false;
	switch (f.kind) {
		case 'enum':
			return !!f.choices?.includes(v);
		case 'uint':
			return uint(v, f.min!, f.max!);
		case 'number':
			return /^\d+(\.\d+)?$/.test(v) && Number(v) >= f.min! && Number(v) <= f.max!;
		case 'device':
			return deviceOk(v);
		case 'ip':
			return ipOk(v);
		case 'ipv6':
			return validators.ipv6(v) === null;
		case 'prefix':
			return prefix(v);
		case 'id':
			return id(v);
		case 'token':
			return /^[A-Za-z0-9_.-]{1,64}$/.test(v);
		case 'path':
			return /^\/[A-Za-z0-9_./-]+$/.test(v) && !v.includes('..');
		case 'action':
			return actionOk(v, filterType);
		default:
			return false;
	}
}
export function validate(
	kind: Kind,
	values: Record<string, string>,
	tables: string[],
): string | null {
	for (const f of fields[kind])
		if (!fieldOk(f, f.kind === 'tables' ? tables : (values[f.key] ?? ''), values.type ?? ''))
			return f.key;
	if (kind === 'filter') {
		if (!['in', 'out', 'redistribute', 'install'].includes(values.type ?? '')) return 'type';
		for (const [p, eq, le, ge] of [
			['ip', 'eq', 'le', 'ge'],
			['src_ip', 'src_eq', 'src_le', 'src_ge'],
		] as const) {
			const max = values[p] && !values[p]!.includes(':') ? 32 : 128;
			if ([eq, le, ge].some((k) => !!values[k] && Number(values[k]) > max)) return p;
			if (values[le] && values[ge] && Number(values[ge]) > Number(values[le])) return ge;
		}
	}
	if (
		kind === 'interface' &&
		values.rtt_min &&
		values.rtt_max &&
		Number(values.rtt_min) >= Number(values.rtt_max)
	)
		return 'rtt_max';
	return null;
}

const FAILED: Record<string, string> = {
	uint: 'validate.range',
	number: 'validate.range',
	ip: 'validate.ipaddr',
	ipv6: 'validate.ipv6',
	enum: 'validate.required',
	device: 'babeld.invalid_device',
	prefix: 'babeld.invalid_prefix',
	id: 'babeld.invalid_id',
	token: 'babeld.invalid_token',
	path: 'babeld.invalid_path',
	action: 'babeld.invalid_action',
};

/** Validator of one field; `get` reads the other options of its section. */
export function validatorFor(kind: Kind, f: Field, get: (option: string) => string): Validator {
	return (v) => {
		if (!v) return null;
		if (f.kind === 'uint' && !/^\d+$/.test(v)) return 'validate.integer';
		if (!fieldOk(f, v, get('type'))) return FAILED[f.kind] ?? 'validate.range';
		if (kind === 'interface' && f.key === 'rtt_max' && get('rtt_min'))
			return Number(v) > Number(get('rtt_min')) ? null : 'babeld.invalid_rtt';
		if (kind === 'filter') {
			const m = /^(src_)?(eq|le|ge)$/.exec(f.key);
			if (!m) return null;
			const [src = '', what] = [m[1], m[2]];
			const prefixOf = get(`${src}ip`);
			if (prefixOf && !prefixOf.includes(':') && Number(v) > 32)
				return 'babeld.invalid_length4';
			if (what === 'ge' && get(`${src}le`) && Number(v) > Number(get(`${src}le`)))
				return 'babeld.invalid_ge';
		}
		return null;
	};
}

/** Hellos received out of the last 16 (babeld keeps them as a bit mask). */
export const hellos = (reach: number | null): number | null =>
	reach === null ? null : [...(reach & 0xffff).toString(2)].filter((b) => b === '1').length;
