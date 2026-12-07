// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import schema from './fields.json';
export interface Field {
	group: string;
	key: string;
	kind: string;
	min?: number;
	max?: number;
}
export const fields: Field[] = schema;
export const groups = [
	{ id: 'local', type: 'local', title: 'local' },
	{ id: 'network', type: 'network', title: 'peer' },
	{ id: 'hostapd', type: 'hostapd', title: 'hostapd' },
	{ id: 'times', type: 'times', title: 'times' },
	{ id: 'global', type: 'metric', title: 'global' },
	{ id: '802_11g', type: 'metric', title: '802_11g' },
	{ id: '802_11a', type: 'metric', title: '802_11a' },
];
export const choices: Record<string, string[]> = {
	log: ['0', '1', '2', '3'],
	transport: ['choice_udp', 'choice_multicast', 'choice_tcp', 'choice_static'],
	kicking: ['choice_off', 'choice_relative', 'choice_absolute', 'choice_both'],
	neighbor: ['choice_off', 'choice_static_nr', 'choice_dynamic_nr'],
};
export function validate(f: Field, value: string): string | null {
	if (!value) return null;
	let ok = value.length <= 256 && !/[\r\n\0]/.test(value);
	if (f.kind === 'int' || f.kind === 'port')
		ok &&= /^-?\d+$/.test(value) && Number(value) >= f.min! && Number(value) <= f.max!;
	else if (f.kind === 'ip') ok &&= validators.ipv4(value) === null;
	else if (f.kind === 'secret') ok &&= new TextEncoder().encode(value).length === 16;
	else if (f.kind === 'path')
		ok &&=
			/^\/(?:var|tmp)\/run\/[A-Za-z0-9_./-]+$/.test(value) &&
			!value.split('/').includes('..');
	else if (f.kind === 'rrm')
		ok &&= /^[pPaAtT]{1,3}$/.test(value) && new Set(value.toUpperCase()).size === value.length;
	else if (f.kind === 'mac')
		ok &&= value
			.trim()
			.split(/\s+/)
			.every((v) => /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(v));
	else if (f.kind === 'ssid') ok &&= new TextEncoder().encode(value).length <= 32;
	return ok ? null : 'dawn.invalid';
}
