// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import schema from './fields.json';

export type FieldDef = (typeof schema)[number];
export const fields = schema;

/** The dialog's headed blocks. `fix` and `no_fix` are one choice there. */
export const groups = {
	general: ['disabled', 'respawn', 'net_only', 'lat', 'lon', 'max_range'],
	radio: ['device_index', 'gain', 'freq', 'ppm', 'enable_agc', 'ifile', 'iformat', 'throttle'],
	decoder: ['fix', 'no_fix', 'modeac', 'gnss', 'mlat'],
	network: [
		'net',
		'net_bind_address',
		'net_ri_port',
		'net_ro_port',
		'net_bi_port',
		'net_bo_port',
		'net_sbs_port',
		'net_ro_size',
		'net_ro_interval',
		'net_heartbeat',
		'net_buffer',
		'net_verbatim',
		'forward_mlat',
	],
	reports: [
		'write_json',
		'write_json_every',
		'json_location_accuracy',
		'stats_every',
		'stats',
		'stats_range',
		'raw',
		'onlyaddr',
		'metric',
	],
} as const;
export type Group = keyof typeof groups;

/** Options that dump1090 10.2 ignores, with the values of the stock configuration. */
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
const STOCK = ['', '0', '/usr/share/dump1090'];

/** Legacy options somebody has set: these no longer do what they say. */
export const leftovers = (section: Record<string, unknown>): string[] =>
	legacy.filter((key) => section[key] !== undefined && !STOCK.includes(String(section[key])));

const trimSlash = (dir: string) => dir.replace(/\/+$/, '');

/** Two receivers must not write into the same report directory, or one inside the other. */
export function overlaps(dir: string, others: string[]): boolean {
	const own = trimSlash(dir);
	return others
		.map(trimSlash)
		.some(
			(other) =>
				!!own &&
				!!other &&
				(own === other || own.startsWith(other + '/') || other.startsWith(own + '/')),
		);
}

export function validate(field: FieldDef, value: string): string | null {
	if (!value) return null;
	let valid = value.length <= 512 && !/[\0\r\n]/.test(value);
	let error = 'dump1090.invalid';
	if (field.kind === 'bool') valid &&= ['0', '1'].includes(value);
	else if (field.kind === 'enum') valid &&= !!field.choices?.includes(value);
	else if (field.kind === 'device') {
		valid &&= /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
		error = 'dump1090.invalid_device';
	} else if (field.kind === 'ip') return validators.ipaddr(value);
	else if (field.kind === 'input' || field.kind === 'output') {
		valid &&= /^\/[A-Za-z0-9_./ -]+$/.test(value) && !value.split('/').includes('..');
		if (field.kind === 'output') valid &&= /^\/(?:var\/run|tmp|mnt|opt|srv)\/.+/.test(value);
		error = field.kind === 'output' ? 'dump1090.invalid_dir' : 'dump1090.invalid_path';
	} else if (field.kind === 'ports') {
		const ports = value.split(',');
		valid &&=
			ports.length <= 32 &&
			(value === '0' ||
				ports.every((p) => /^\d{1,5}$/.test(p) && Number(p) > 0 && Number(p) <= 65535)) &&
			new Set(ports.map(Number)).size === ports.length;
		error = 'dump1090.invalid_ports';
	} else if (field.kind === 'int' || field.kind === 'float') {
		if (!(field.kind === 'int' ? /^\d+$/ : /^-?(?:\d+(?:\.\d+)?|\.\d+)$/).test(value))
			return field.kind === 'int' ? 'validate.integer' : 'dump1090.invalid_number';
		valid &&= Number(value) >= (field.min ?? 0) && Number(value) <= (field.max ?? 2147483647);
		error = 'validate.range';
	}
	return valid ? null : error;
}
