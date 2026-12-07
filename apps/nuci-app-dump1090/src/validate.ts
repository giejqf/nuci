// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import schema from './fields.json';
export const fields = schema;
export const groups = ['receiver', 'network', 'reports'] as const;
export const legacy = [
	'html_dir',
	'net_beast',
	'net_http_port',
	'net_fatsv_port',
	'no_crc_check',
	'phase_enhance',
	'aggressive',
	'snip',
	'debug',
	'oversample',
	'dcfilter',
	'measure_noise',
];
export function validate(field: (typeof fields)[number], value: string): string | null {
	if (!value) return null;
	let valid = value.length <= 512 && !/[\0\r\n]/.test(value);
	if (field.kind === 'bool') valid &&= ['0', '1'].includes(value);
	else if (field.kind === 'enum') valid &&= !!field.choices?.includes(value);
	else if (field.kind === 'device') valid &&= /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
	else if (field.kind === 'ip') valid &&= validators.ipaddr(value) === null;
	else if (field.kind === 'input' || field.kind === 'output') {
		valid &&= /^\/[A-Za-z0-9_./ -]+$/.test(value) && !value.split('/').includes('..');
		if (field.kind === 'output') valid &&= /^\/(?:var\/run|tmp|mnt|opt|srv)\/.+/.test(value);
	} else if (field.kind === 'ports') {
		const ports = value.split(',');
		valid &&=
			ports.length <= 32 &&
			(value === '0' ||
				ports.every((p) => /^\d{1,5}$/.test(p) && Number(p) > 0 && Number(p) <= 65535)) &&
			new Set(ports.map(Number)).size === ports.length;
	} else if (field.kind === 'int' || field.kind === 'float')
		valid &&=
			(field.kind === 'int' ? /^\d+$/ : /^-?(?:\d+(?:\.\d+)?|\.\d+)$/).test(value) &&
			Number(value) >= (field.min ?? 0) &&
			Number(value) <= (field.max ?? 2147483647);
	return valid ? null : 'dump1090.invalid';
}
