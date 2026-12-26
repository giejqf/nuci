// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';
import { validators, type Validator } from '@nuci/ui';

export const PROXY_TYPES = ['tcp', 'http', 'https', 'socks5', 'iod'] as const;
export type ProxyType = (typeof PROXY_TYPES)[number];

export const TYPE_LABELS: Record<ProxyType, string> = {
	tcp: 'TCP',
	http: 'HTTP',
	https: 'HTTPS',
	socks5: 'SOCKS5',
	iod: 'IoD',
};

const PROXY_OPTIONS = [
	'local_ip',
	'local_port',
	'remote_port',
	'custom_domains',
	'subdomain',
	'service_type',
	'start_time',
	'end_time',
	'enabled',
] as const;
export type ProxyOption = (typeof PROXY_OPTIONS)[number];

const WEB: ProxyOption[] = [
	'local_ip',
	'local_port',
	'custom_domains',
	'subdomain',
	'start_time',
	'end_time',
	'enabled',
];
/** What the init script reads for each type. */
export const OPTIONS: Record<ProxyType, ProxyOption[]> = {
	tcp: [
		'local_ip',
		'local_port',
		'remote_port',
		'service_type',
		'start_time',
		'end_time',
		'enabled',
	],
	http: WEB,
	https: WEB,
	socks5: ['remote_port', 'start_time', 'end_time', 'enabled'],
	iod: ['local_port', 'remote_port', 'enabled'],
};

/** Level names by number: xfrpc takes syslog levels. */
export const LOG_LEVELS = [
	'emerg',
	'alert',
	'crit',
	'err',
	'warning',
	'notice',
	'info',
	'debug',
] as const;

export const isProxyType = (type: string): type is ProxyType =>
	(PROXY_TYPES as readonly string[]).includes(type);

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

export const emptyProxy = (): Record<ProxyOption, string> =>
	Object.fromEntries(PROXY_OPTIONS.map((o) => [o, ''])) as Record<ProxyOption, string>;

export const proxyValues = (section: UciSection): Record<ProxyOption, string> =>
	Object.fromEntries(PROXY_OPTIONS.map((o) => [o, text(section[o])])) as Record<
		ProxyOption,
		string
	>;

/** uci booleans as the init script reads them. */
export const isOn = (value: unknown, fallback = true): boolean =>
	value == null || value === ''
		? fallback
		: ['1', 'true', 'on', 'yes', 'enabled'].includes(text(value));

const endpoint = (ip: string, port: string): string =>
	`${ip.includes(':') ? `[${ip}]` : ip}:${port || '—'}`;

export const localEnd = (p: UciSection): string =>
	p['.type'] === 'socks5' ? '—' : endpoint(text(p.local_ip) || '127.0.0.1', text(p.local_port));

export const remoteEnd = (p: UciSection): string =>
	OPTIONS[p['.type'] as ProxyType].includes('custom_domains')
		? [text(p.custom_domains), text(p.subdomain)].filter(Boolean).join(', ') || '—'
		: text(p.remote_port) || '—';

export const proxyName: Validator = (v) =>
	/^[a-zA-Z0-9_]{1,48}$/.test(v) ? null : 'app.xfrpc.invalid_name';

export const host: Validator = (v) =>
	validators.ipaddr(v) === null || validators.hostname(v) === null
		? null
		: 'app.xfrpc.invalid_host';

export const domainList: Validator = (v) =>
	v === '' ||
	v.split(',').every((d) => {
		const name = d.trim();
		return name !== '' && validators.hostname(name) === null;
	})
		? null
		: 'app.xfrpc.invalid_domain';

export const subdomain: Validator = (v) =>
	v === '' || /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(v)
		? null
		: 'app.xfrpc.invalid_subdomain';

/** A whole hour: xfrpc exits when it finds anything else. */
export const hour: Validator = (v) =>
	validators.integer(0, 23)(v) === null ? null : 'app.xfrpc.invalid_hour';
