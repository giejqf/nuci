// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import schema from './fields.json';
export const fields = schema;
export const groups = ['main', 'server', 'client', 'pop', 'advanced'] as const;
export const modes = ['server', 'proxy', 'client', 'cmdline'] as const;
export function lines(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((v): v is string => typeof v === 'string')
		: typeof value === 'string' && value
			? [value]
			: [];
}
export function argumentsList(value: unknown): string[] {
	return Array.isArray(value)
		? lines(value)
		: typeof value === 'string'
			? value.trim().split(/\s+/).filter(Boolean)
			: [];
}
export function validPath(value: string): boolean {
	return (
		value.length <= 512 &&
		/^\/[A-Za-z0-9_./ -]+$/.test(value) &&
		!value.split('/').includes('..')
	);
}
export function validate(field: (typeof fields)[number], value: string): string | null {
	if (!value) return null;
	let valid = value.length <= 1024 && !/[\0\r\n]/.test(value);
	if (field.kind === 'mode') valid &&= modes.includes(value as (typeof modes)[number]);
	else if (field.kind === 'bool') valid &&= ['0', '1'].includes(value);
	else if (field.kind === 'port')
		valid &&= /^\d{1,5}$/.test(value) && Number(value) > 0 && Number(value) <= 65535;
	else if (field.kind === 'file') valid &&= validPath(value);
	else if (field.kind === 'ca') valid &&= value === '<default>' || validPath(value);
	else if (field.kind === 'directory')
		valid &&=
			validPath(value) && /^\/(?:var\/(?:spool|log|run)|tmp|mnt|opt|srv)\/.+/.test(value);
	else if (field.kind === 'ip' || field.kind === 'ips')
		valid &&= validators.ipaddr(value) === null;
	else if (field.kind === 'host') valid &&= validators.hostname(value) === null;
	else if (field.kind === 'endpoint') {
		const match = value.match(/^(?:\[([^\]]+)\]|([^:]+)):(\d{1,5})$/);
		valid &&=
			!!match &&
			Number(match[3]) > 0 &&
			Number(match[3]) <= 65535 &&
			(match[1]
				? validators.ipaddr(match[1]) === null
				: validators.hostname(match[2]!) === null || validators.ipaddr(match[2]!) === null);
	} else if (field.kind === 'program' || field.kind === 'programs')
		valid &&=
			validPath(value) ||
			/^(?:account:|exit:\d{1,3}|copy:[A-Za-z0-9_.,:-]*|deliver:[A-Za-z0-9_./,:=-]*|spam(?:-edit)?:[A-Za-z0-9_.:[\]-]+)$/.test(
				value,
			);
	return valid ? null : 'email.invalid';
}
