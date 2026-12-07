// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';
export interface Setting {
	key: string;
	kind?: 'toggle' | 'password' | 'database';
	validate?: Validator;
	placeholder?: string;
}
const number = (min: number, max = 2147483647) => validators.integer(min, max);
export const path: Validator = (v) =>
	!v ||
	(v.startsWith('/') &&
		v !== '/' &&
		!v.split('/').includes('..') &&
		![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
		? null
		: 'openlist.invalid_path';
export const url: Validator = (v) => {
	if (!v) return null;
	try {
		const u = new URL(v);
		return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
			? null
			: 'openlist.invalid_url';
	} catch {
		return 'openlist.invalid_url';
	}
};
export const listener: Validator = (v) => (v === '-1' ? null : validators.port(v));

/** A navigation link only, using the saved listener and the router's current host. */
export function webUrl(
	hostname: string,
	http: string,
	https: string,
	force: boolean,
): string | null {
	const secure = force || http === '-1';
	const port = secure ? https : http;
	if (!port || port === '-1' || validators.port(port)) return null;
	try {
		const url = new URL(`${secure ? 'https' : 'http'}://${hostname}`);
		url.port = port;
		return url.href;
	} catch {
		return null;
	}
}
export const groups: { id: string; fields: Setting[] }[] = [
	{
		id: 'general',
		fields: [
			{ key: 'enabled', kind: 'toggle' },
			{ key: 'debug', kind: 'toggle' },
			{
				key: 'listen_addr',
				validate: validators.ipaddr,
				placeholder: '0.0.0.0',
			},
			{ key: 'listen_http_port', validate: listener, placeholder: '5244' },
			{ key: 'site_login_expire', validate: number(1) },
			{ key: 'site_max_connections', validate: number(0) },
			{ key: 'site_tls_insecure', kind: 'toggle' },
		],
	},
	{
		id: 'https',
		fields: [
			{ key: 'listen_https_port', validate: listener, placeholder: '-1' },
			{ key: 'listen_force_https', kind: 'toggle' },
			{ key: 'listen_cert_file', validate: path },
			{ key: 'listen_key_file', validate: path },
			{ key: 'listen_unix_file', validate: path },
			{
				key: 'listen_unix_file_perm',
				validate: (v) => (!v || /^[0-7]{3,4}$/.test(v) ? null : 'openlist.invalid_mode'),
			},
		],
	},
	{
		id: 'site',
		fields: [
			{ key: 'site_url', validate: url },
			{ key: 'site_cdn', validate: url },
		],
	},
	{
		id: 'database',
		fields: [
			{ key: 'db_type', kind: 'database' },
			{ key: 'db_host' },
			{ key: 'db_port', validate: number(0, 65535) },
			{ key: 'db_user' },
			{ key: 'db_pass', kind: 'password' },
			{ key: 'db_name' },
			{ key: 'db_table_prefix' },
			{ key: 'db_ssl_mode' },
		],
	},
	{
		id: 'logging',
		fields: [
			{ key: 'log_enable', kind: 'toggle' },
			{ key: 'log_max_size', validate: number(1) },
			{ key: 'log_max_backups', validate: number(0) },
			{ key: 'log_max_age', validate: number(0) },
		],
	},
];
