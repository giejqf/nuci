// SPDX-License-Identifier: Apache-2.0
//
// The options of an emailrelay section (fields.json), which of them a mode
// uses, and what they accept. The router checks everything again
// (email-spec.uc) before it starts the daemon.
import { validators } from '@nuci/ui';
import schema from './fields.json';

export interface Field {
	key: string;
	kind: string;
	group: string;
	placeholder?: string;
}
export const fields: Field[] = schema;
export const modes = ['server', 'proxy', 'client', 'cmdline'];

type Get = (option: string) => unknown;
const on = (get: Get, option: string) => get(option) === '1';
const set = (get: Get, option: string) => get(option) !== undefined && get(option) !== '';

export function tabsOf(mode: string): string[] {
	if (mode === 'cmdline') return ['main', 'advanced'];
	if (mode === 'client') return ['main', 'client', 'advanced'];
	if (mode === 'proxy') return ['main', 'server', 'client', 'pop', 'advanced'];
	return ['main', 'server', 'pop', 'advanced'];
}

/** Whether the mode and the switches of an instance make use of a field. */
export function shown(field: Field, get: Get): boolean {
	const { key } = field;
	const mode = String(get('mode') ?? 'server');
	if (['mode', 'enabled', 'extra_cmdline'].includes(key)) return true;
	if (mode === 'cmdline') return false;
	if (['smarthost', 'client_filter'].includes(key)) return mode !== 'server';
	if (['filter', 'address_verifier', 'delivery_dir'].includes(key)) return mode !== 'client';
	if (key === 'dnsbl') return mode !== 'client' && (on(get, 'remote_clients') || set(get, key));
	const parent = /^((?:server|client)_tls|pop)_/.exec(key)?.[1];
	if (!parent) return true;
	// A stored value stays in effect, so it stays visible.
	return on(get, parent) || (field.kind !== 'bool' && set(get, key));
}

/** Fields the daemon cannot do without. */
export function required(field: Field, get: Get): boolean {
	if (!shown(field, get)) return false;
	if (field.key === 'smarthost') return true;
	if (field.key === 'server_tls_certificate') return on(get, 'server_tls');
	return field.key === 'pop_auth' && on(get, 'pop');
}

export const hints: Record<string, string> = {
	smarthost: 'smarthost_hint',
	domain: 'domain_hint',
	spool_dir: 'spool_hint',
	delivery_dir: 'delivery_hint',
	smtp_server_interface: 'listen_hint',
	pop_server_interface: 'listen_hint',
	server_auth: 'server_auth_hint',
	client_auth: 'client_auth_hint',
	pop_auth: 'server_auth_hint',
	server_tls_certificate: 'certificate_hint',
	client_tls_certificate: 'certificate_hint',
	server_tls_verify: 'server_verify_hint',
	client_tls_verify: 'client_verify_hint',
	filter: 'filter_hint',
	client_filter: 'filter_hint',
	address_verifier: 'verifier_hint',
	dnsbl: 'dnsbl_hint',
	extra_cmdline: 'argument_hint',
};

/** Files only root may read; certificates of authorities are public. */
export const isPrivate = (role: string) => role.endsWith('_auth') || role.endsWith('_key');

/** "25 → mail.example.net:587" */
export function connection(get: Get): string {
	const mode = get('mode') ?? 'server';
	if (mode === 'cmdline') return '—';
	const port = String(get('port') || '25');
	if (mode === 'server') return port;
	const host = String(get('smarthost') || '—');
	return mode === 'proxy' ? `${port} → ${host}` : `→ ${host}`;
}

export const sectionName = (value: string) =>
	/^[A-Za-z0-9_]{1,64}$/.test(value) ? null : 'validate.section_name';

/** Long options the router passes on (BOOLS, VALUES and extra() in email-spec.uc). */
export const FLAGS =
	'no-daemon log no-syslog as-server forward forward-on-disconnect dont-serve no-smtp pop pop-by-name pop-no-delete server-tls server-tls-connection server-tls-required client-tls client-tls-connection client-tls-required forward-to-all forward-to-some immediate remote-clients anonymous verbose log-time log-address admin-terminate'.split(
		' ',
	);
export const VALUES =
	'as-proxy as-client port pop-port admin forward-to spool-dir delivery-dir domain client-interface server-auth client-auth pop-auth server-tls-certificate client-tls-certificate server-tls-verify client-tls-verify filter client-filter address-verifier dnsbl interface server-auth-config client-auth-config server-smtp-config client-smtp-config tls-config client-tls-server-name client-tls-verify-name log-format connection-timeout idle-timeout response-timeout prompt-timeout filter-timeout poll size'.split(
		' ',
	);

/** One argument: an option (with or without its value) or the value of the one before. */
function argument(value: string): string | null {
	if (!value.startsWith('-')) return null;
	const [, name, assigned] = /^--([a-z-]+)(=.+)?$/.exec(value) ?? [];
	if (!name) return 'email.invalid.argument';
	return VALUES.includes(name) || (FLAGS.includes(name) && !assigned)
		? null
		: 'email.invalid.argument';
}

export function validPath(value: string): boolean {
	return (
		value.length <= 512 &&
		/^\/[A-Za-z0-9_./ -]+$/.test(value) &&
		!value.split('/').includes('..')
	);
}

function endpoint(value: string): boolean {
	const [, v6, host, port] = /^(?:\[([^\]]+)\]|([^:]+)):(\d{1,5})$/.exec(value) ?? [];
	if (validators.port(port ?? '0') !== null) return false;
	return v6
		? validators.ipaddr(v6) === null
		: validators.hostname(host!) === null || validators.ipaddr(host!) === null;
}

export function validate(field: Pick<Field, 'kind'>, value: string): string | null {
	if (!value) return null;
	const check = (ok: boolean, why: string) => (ok ? null : `email.invalid.${why}`);
	if (value.length > 1024 || /[\0\r\n]/.test(value)) return 'email.invalid.text';
	switch (field.kind) {
		case 'port':
			return validators.port(value);
		case 'ip':
		case 'ips':
			return validators.ipaddr(value);
		case 'host':
			return validators.hostname(value);
		case 'file':
			return check(validPath(value), 'path');
		case 'ca':
			return check(value === '<default>' || validPath(value), 'path');
		case 'directory':
			return check(
				validPath(value) && /^\/(?:var\/(?:spool|log|run)|tmp|mnt|opt|srv)\/.+/.test(value),
				'directory',
			);
		case 'endpoint':
			return check(endpoint(value), 'endpoint');
		case 'program':
		case 'programs':
			return check(
				validPath(value) ||
					/^(?:account:|exit:\d{1,3}|copy:[A-Za-z0-9_.,:-]*|deliver:[A-Za-z0-9_./,:=-]*|spam(?:-edit)?:[A-Za-z0-9_.:[\]-]+)$/.test(
						value,
					),
				'program',
			);
		case 'argv':
			return argument(value);
		default:
			return null;
	}
}
