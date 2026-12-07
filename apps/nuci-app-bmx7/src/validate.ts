// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import raw from './fields.json';
export type Kind = 'bmx7' | 'dev' | 'unicastHna' | 'ipVersion';
export interface Field {
	key: string;
	kind: string;
	label: string;
	min?: number;
	max?: number;
	def?: number | string;
	dynamic?: number;
	choices?: string[];
}
export const fields: Record<Kind, Field[]> = raw;
export const kinds: Kind[] = ['bmx7', 'dev', 'unicastHna', 'ipVersion'];
export const nameOk = (v: string) => /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(v);
export const deviceOk = (v: string) => /^[A-Za-z0-9_][A-Za-z0-9_.@-]{0,14}$/.test(v);
export function prefixOk(v: string) {
	const p = v.split('/');
	return (
		p.length === 2 &&
		/^[0-9a-f:]+$/i.test(p[0]!) &&
		validators.ipv6(p[0]!) === null &&
		/^\d{1,3}$/.test(p[1]!) &&
		Number(p[1]) <= 128
	);
}
export function fieldOk(f: Field, v: string): boolean {
	if (!v) return !['dev', 'unicastHna', 'ipVersion'].includes(f.key);
	if (v.length > 128 || /[\0\r\n]/.test(v)) return false;
	if (f.kind === 'enum') return !!f.choices?.includes(v);
	if (f.kind === 'uint') return /^\d+$/.test(v) && Number(v) >= f.min! && Number(v) <= f.max!;
	if (f.kind === 'hostname') return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/.test(v);
	if (f.kind === 'device') return deviceOk(v);
	if (f.kind === 'prefix') return prefixOk(v);
	if (f.kind === 'autoPrefix') return prefixOk(v) && v.endsWith('/16');
	if (f.kind === 'linkPrefix') return prefixOk(v) && /^fe[89ab]/i.test(v);

	return false;
}
export function validate(k: Kind, v: Record<string, string>): string | null {
	for (const f of fields[k]) if (!fieldOk(f, v[f.key] ?? '')) return f.key;
	if (k === 'bmx7' && Number(v.txMinInterval || 100) > Number(v.txAvgInterval || 800))
		return 'txAvgInterval';
	return null;
}
