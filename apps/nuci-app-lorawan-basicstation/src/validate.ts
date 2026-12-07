// SPDX-License-Identifier: Apache-2.0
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
export interface Row {
	id: string;
	group: string;
	values: Record<string, string | string[]>;
}
export const fields: Field[] = raw;
export const groups: Group[] = ['station', 'auth', 'sx130x', 'rfconf', 'rssitcomp', 'txlut'];
export const nameOk = (s: string) => /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(s);
export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/) : []);
export const flag = (s: string) =>
	['yes', 'on', 'true', 'enabled'].includes(s)
		? '1'
		: ['no', 'off', 'false', 'disabled'].includes(s)
			? '0'
			: s;
export function valueOf(f: Field, v: unknown): string {
	if (v === undefined || v === null || v === '') v = f.default;
	return Array.isArray(v) ? v.join('\n') : f.kind === 'flag' ? flag(String(v)) : String(v);
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
const scalar = (s: string, max: number) =>
	bytes(s) <= max &&
	Array.from(s).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127) &&
	!s.includes('\\');
export function privateKey(s: string): boolean {
	const m = s.match(
		/^-----BEGIN ((?:RSA |EC )?PRIVATE KEY)-----\s+[A-Za-z0-9+/=\s]+-----END ((?:RSA |EC )?PRIVATE KEY)-----\s*$/,
	);
	return bytes(s) <= 16384 && !!m && m[1] === m[2];
}
export function fieldOk(f: Field, s: string): boolean {
	if (f.kind === 'rfrefs') return words(s).length <= 32 && words(s).every(nameOk);
	if (!s) return !f.required;
	if (f.kind === 'key') return privateKey(s);
	if (!scalar(s, f.kind === 'token' ? 8192 : 512)) return false;
	if (f.kind === 'token') return true;
	if (s.includes('"') || s.includes("'")) return false;
	if (f.kind === 'flag') return ['0', '1'].includes(flag(s));
	if (f.kind === 'enum') return !!f.options?.includes(s);
	if (f.kind === 'uint')
		return /^(0|[1-9]\d{0,9})$/.test(s) && Number(s) >= f.min! && Number(s) <= f.max!;
	if (f.kind === 'float')
		return /^-?\d+(\.\d+)?$/.test(s) && Number(s) >= f.min! && Number(s) <= f.max!;
	if (f.kind === 'device') return /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,31}$/.test(s);
	if (['rfref', 'rssiref'].includes(f.kind)) return nameOk(s);
	if (f.kind === 'host')
		return (
			/^\[[0-9a-fA-F:]+\]$/.test(s) ||
			/^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(s)
		);
	if (f.kind === 'devicepath')
		return (
			s.length <= 255 && /^\/dev\/[A-Za-z0-9_./:-]+$/.test(s) && !s.split('/').includes('..')
		);
	return (
		f.kind === 'certificate' &&
		s.length <= 255 &&
		/^\/[A-Za-z0-9_./-]+$/.test(s) &&
		!s.split('/').includes('..')
	);
}
export function rowOf(id: string, group: string, v: Record<string, string>): Row {
	return {
		id,
		group,
		values: Object.fromEntries(
			fields
				.filter((f) => f.group === group)
				.map((f) => [
					f.key,
					f.kind === 'rfrefs' ? words(v[f.key] ?? '') : (v[f.key] ?? ''),
				]),
		),
	};
}
export function validate(
	id: string,
	group: Group,
	v: Record<string, string>,
	rows: Row[],
): string | null {
	if (!nameOk(id)) return 'id';
	for (const f of fields.filter((f) => f.group === group)) {
		if (
			group === 'auth' &&
			((f.key === 'key' && v.mode !== 'serverAndClient') ||
				(f.key === 'token' && v.mode !== 'serverAndClientToken') ||
				(['crt', 'trust'].includes(f.key) && v.mode === 'no'))
		)
			continue;
		if (!fieldOk(f, v[f.key] ?? '')) return f.key;
	}
	if (group === 'auth') {
		if (v.mode !== 'no' && !v.trust) return 'trust';
		if (v.mode === 'serverAndClient' && (!v.key || !v.crt)) return !v.key ? 'key' : 'crt';
		if (v.mode === 'serverAndClientToken' && !v.token) return 'token';
		if (rows.some((r) => r.id !== id && r.group === 'auth' && r.values.cred === v.cred))
			return 'cred';
	}
	const all = [...rows.filter((r) => r.id !== id), rowOf(id, group, v)],
		rf = all.filter((r) => r.group === 'rfconf').map((r) => r.id),
		rssi = all.filter((r) => r.group === 'rssitcomp').map((r) => r.id);
	if (
		group === 'rfconf' &&
		rf.some((other) => other !== id && (other.includes(id) || id.includes(other)))
	)
		return 'id';
	if (group === 'sx130x')
		for (const key of ['radio0', 'radio1']) if (!rf.includes(v[key] ?? '')) return key;
	if (group === 'rfconf' && !rssi.includes(v.useRssiTcomp ?? '')) return 'useRssiTcomp';
	if (group === 'txlut')
		for (const target of words(v.usedBy ?? '')) {
			if (!rf.includes(target)) return 'usedBy';
			if (
				all.filter(
					(r) =>
						r.group === 'txlut' &&
						Array.isArray(r.values.usedBy) &&
						r.values.usedBy.includes(target),
				).length > 16
			)
				return 'usedBy';
		}
	return null;
}
export function referenced(id: string, rows: Row[]): boolean {
	return rows.some(
		(r) =>
			r.id !== id &&
			(['radio0', 'radio1', 'useRssiTcomp'].some((k) => r.values[k] === id) ||
				(Array.isArray(r.values.usedBy) && r.values.usedBy.includes(id))),
	);
}
