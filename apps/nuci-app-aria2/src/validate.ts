// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';
import definitions from './fields.json';
export type Group = 'general' | 'rpc' | 'downloads' | 'http' | 'proxy' | 'bt' | 'advanced';
export interface Field {
	key: string;
	group: Group;
	kind: 'text' | 'path' | 'integer' | 'decimal' | 'size' | 'ports' | 'enum' | 'list';
	min?: number;
	max?: number;
	choices?: string[];
	default?: string;
	secret?: boolean;
}
export const fields = definitions as Field[];
export const groups: Group[] = ['general', 'rpc', 'downloads', 'http', 'proxy', 'bt', 'advanced'];
export type Values = Record<string, string | string[]>;
export const nameOk = (s: string) => /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(s);
export const oneLine = (s: string, limit = 4096) =>
	new TextEncoder().encode(s).length <= limit &&
	[...s].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127);
export const pathOk = (s: string) =>
	oneLine(s, 1024) && s.startsWith('/') && !s.split('/').some((p) => p === '.' || p === '..');
export const on = (s: unknown) => ['1', 'true', 'yes', 'on', 'enabled'].includes(String(s ?? ''));
function portsOk(s: string) {
	return (
		oneLine(s, 128) &&
		s.split(',').every((v) => {
			const m = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(v);
			return (
				m &&
				Number(m[1]) >= 1 &&
				Number(m[1]) <= 65535 &&
				(!m[2] || (Number(m[2]) >= Number(m[1]) && Number(m[2]) <= 65535))
			);
		})
	);
}
/**
 * The init script passes text through an unquoted `echo`: wildcards become file names,
 * spaces are squeezed, and `-e` would turn a typed \n into a new line of the file.
 */
const survivesEcho = (f: Field, v: string) =>
	!/^-|^\s|\s$|\s\s|[*?]/.test(v) && (f.key === 'all_proxy' || !v.includes('['));
export function valueOk(f: Field, v: string | string[] | undefined): boolean {
	if (v === undefined || v === '') return true;
	if (f.kind === 'list')
		return (
			(Array.isArray(v) ? v : [v]).length <= 128 &&
			(Array.isArray(v) ? v : [v]).every(
				(s) =>
					oneLine(s, 8192) &&
					(!s ||
						(f.key === 'header'
							? /^[A-Za-z0-9!#$%&'*+.^_`|~-]+:\s*.+$/.test(s)
							: f.key === 'extra_settings'
								? /^[a-z][a-z0-9-]*=.*/.test(s)
								: f.key === 'bt_tracker'
									? /^(?:https?|udp|wss?):\/\/\S+$/.test(s)
									: true)),
			)
		);
	if (typeof v !== 'string' || !oneLine(v)) return false;
	if ((f.kind === 'text' || f.kind === 'path') && !survivesEcho(f, v)) return false;
	if (f.kind === 'enum')
		return f.choices?.join(',') === '0,1'
			? ['0', '1', 'true', 'false', 'yes', 'no', 'on', 'off', 'enabled', 'disabled'].includes(
					v,
				)
			: !!f.choices?.includes(v);
	if (f.kind === 'integer')
		return /^\d+$/.test(v) && Number(v) >= (f.min ?? 0) && Number(v) <= (f.max ?? 2147483647);
	if (f.kind === 'decimal') return /^\d+(?:\.\d+)?$/.test(v) && Number(v) <= 1e9;
	if (f.kind === 'size') return /^\d+[KkMmGg]?$/.test(v);
	if (f.kind === 'ports') return portsOk(v);
	if (f.kind === 'path')
		return f.key === 'config_dir'
			? configDirOk(v)
			: f.key === 'log'
				? pathOk(v) && /\/(aria2|aria2c)[A-Za-z0-9_.-]*\.log$/.test(v)
				: pathOk(v);
	if (f.key === 'user') return /^[a-z_][a-z0-9_-]{0,31}$/.test(v);
	return true;
}
/** The rule of one field for the form; the message says what fits. */
export const check =
	(f: Field): Validator =>
	(v) =>
		valueOk(f, f.kind === 'list' ? [v] : v)
			? null
			: f.key === 'log'
				? 'aria2.err_log'
				: f.key === 'config_dir'
					? 'aria2.err_config_dir'
					: f.kind === 'list'
						? `aria2.err_${f.key}`
						: `aria2.err_${f.kind}`;

export function validate(name: string, values: Values): { key: string; field?: string } | null {
	if (!nameOk(name)) return { key: 'aria2.invalid_name' };
	if (new TextEncoder().encode(JSON.stringify(values)).length > 32768)
		return { key: 'aria2.too_large' };
	for (const f of fields)
		if (!valueOk(f, values[f.key])) return { key: 'aria2.invalid_value', field: f.key };
	if (on(values.enabled)) {
		if (!values.dir || typeof values.dir !== 'string' || !pathOk(values.dir))
			return { key: 'aria2.invalid_value', field: 'dir' };
		if (values.rpc_auth_method === 'token' && !values.rpc_secret)
			return { key: 'aria2.required_secret' };
		if (values.rpc_auth_method === 'user_pass' && !values.rpc_user)
			return { key: 'aria2.required_user' };
		if (values.rpc_secure === 'true' && !values.rpc_certificate)
			return { key: 'aria2.required_certificate' };
	}
	return null;
}

/** Honor existing native overrides; expose DHT through one authoritative control. */
export function readDht(scalar: Record<string, string>, extras: string[]): string[] {
	for (const line of extras) {
		const m = /^(enable-dht6?)=(true|false)$/.exec(line);
		if (m) scalar[m[1]!.replaceAll('-', '_')] = m[2]!;
	}
	return extras.filter((line) => !/^enable-dht6?=/.test(line));
}
/** The native init only emits enabled DHT flags; explicit false needs an override. */
export function writeDht(values: Values): Values {
	const next: Values = { ...values };
	const raw = next.extra_settings;
	const extras = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(
		(line) => !/^enable-dht6?=/.test(line),
	);
	for (const key of ['enable_dht', 'enable_dht6'])
		if (next[key] === 'false') extras.push(key.replaceAll('_', '-') + '=false');
	next.extra_settings = extras;
	return next;
}

/**
 * The init script puts quotes around the entries of `header`, and aria2 sends them along.
 * As `header=…` among the extra settings they arrive as written.
 */
export function readHeaders(headers: string[], extras: string[]): [string[], string[]] {
	const own = extras.filter((line) => line.startsWith('header='));
	return [
		[...headers.filter(Boolean), ...own.map((line) => line.slice('header='.length))],
		extras.filter((line) => line && !own.includes(line)),
	];
}
export function writeHeaders(values: Values): Values {
	const list = (key: string) => (Array.isArray(values[key]) ? (values[key] as string[]) : []);
	return {
		...values,
		header: [],
		extra_settings: [...list('extra_settings'), ...list('header').map((h) => 'header=' + h)],
	};
}

export function overlapDirs(a: string, b: string): boolean {
	const norm = (s: string) => '/' + s.split('/').filter(Boolean).join('/');
	const x = norm(a),
		y = norm(b);
	return x === y || x.startsWith(y + '/') || y.startsWith(x + '/');
}

export function configDirOk(v: string): boolean {
	const parts = v.split('/').filter(Boolean),
		path = '/' + parts.join('/');
	return (
		pathOk(v) &&
		parts.length >= 2 &&
		![
			'/etc/config',
			'/etc/init.d',
			'/etc/ssl',
			'/etc/rc.d',
			'/var/etc',
			'/var/run',
			'/var/log',
			'/var/lib',
			'/var/spool',
			'/tmp/etc',
			'/tmp/run',
			'/tmp/log',
			'/usr/bin',
			'/usr/sbin',
			'/usr/lib',
			'/usr/share',
			'/www/nuci',
		].includes(path)
	);
}
