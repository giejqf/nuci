// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import raw from './fields.json';
export type Kind = keyof typeof raw;
export interface Field {
	key: string;
	kind: string;
	label: string;
	min?: number;
	max?: number;
	choices?: string[];
}
export const fields: Record<Kind, Field[]> = raw;
export const kinds = Object.keys(fields) as Kind[];
export const sourceKinds = ['server', 'pool', 'peer'];
export const singleton = (k: Kind) => !sourceKinds.includes(k) && k !== 'allow';
export const nameOk = (v: string) => /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(v);
export function hostOk(v: string): boolean {
	if (v.length > 253) return false;
	if (/^[0-9.]+$/.test(v)) return validators.ipv4(v) === null;
	if (v.includes(':')) return /^[0-9a-f:]+$/i.test(v) && validators.ipv6(v) === null;
	return v
		.replace(/\.$/, '')
		.split('.')
		.every((p) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(p));
}
export function fieldOk(f: Field, v: string): boolean {
	if (!v) return f.key !== 'hostname';
	if (v.length > 512 || /[\0\r\n]/.test(v)) return false;
	if (f.kind === 'enum') return !!f.choices?.includes(v);
	if (f.kind === 'int') return /^-?\d+$/.test(v) && Number(v) >= f.min! && Number(v) <= f.max!;
	if (f.kind === 'float')
		return (
			/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) &&
			Number(v) >= f.min! &&
			Number(v) <= f.max!
		);
	if (f.kind === 'samples') return /^(0|1|[4-9]|[1-5][0-9]|6[0-4])$/.test(v);
	if (f.kind === 'host') return hostOk(v);
	if (f.kind === 'path') return /^\/[A-Za-z0-9_./-]+$/.test(v) && !v.includes('..');
	if (f.kind === 'interfaces')
		return v.trim().split(/\s+/).length <= 32 && v.trim().split(/\s+/).every(nameOk);
	return false;
}
export function validate(k: Kind, v: Record<string, string>, name: string): string | null {
	for (const f of fields[k]) if (!fieldOk(f, v[f.key] ?? '')) return f.key;
	if (sourceKinds.includes(k) && v.minpoll && v.maxpoll && +v.minpoll > +v.maxpoll)
		return 'maxpoll';
	if (k === 'pool' && v.maxsources && name !== 'pool') return 'maxsources';
	if (k === 'makestep' && !!v.threshold !== !!v.limit) return v.threshold ? 'limit' : 'threshold';
	if (k === 'smoothtime' && !!v.maxppm !== !!v.maxwander)
		return v.maxppm ? 'maxwander' : 'maxppm';
	return null;
}
