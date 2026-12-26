// SPDX-License-Identifier: Apache-2.0
//
// The settings of /etc/config/keepalived, from the schema that the rpcd plugin
// checks too: which values are valid, needed and in use.
import { t } from '@nuci/i18n';
import { validators } from '@nuci/ui';
import raw from '../root/usr/share/nuci/keepalived-schema.json';

export interface Field {
	key: string;
	kind: string;
	min?: number;
	max?: number;
	choices?: string[];
	/** Section type whose entries this field names. */
	ref?: string;
	required?: boolean;
}

export const schema: Record<string, Field[]> = raw;

/** Reads another option of the entry being edited. */
export type Read = (key: string) => string;

export const token = (s: string) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(s);
export const ip = (s: string) =>
	!!s && (validators.ipv4(s) === null || validators.ipv6(s) === null);

const RULES: Record<string, (v: string) => boolean> = {
	device: (v) => /^[A-Za-z0-9_][A-Za-z0-9_.:@-]{0,14}$/.test(v),
	path: (v) =>
		/^\/[A-Za-z0-9_./-]+$/.test(v) && !v.split('/').some((x) => x === '.' || x === '..'),
	label: (v) => /^[A-Za-z0-9_]{1,4}$/.test(v),
	password: (v) => /^[!-~]{1,8}$/.test(v),
	email: (v) => /^[A-Za-z0-9_.+@-]+@[A-Za-z0-9.-]+$/.test(v),
	host: (v) => ip(v) || /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(v),
	digest: (v) => /^[0-9a-fA-F]{32}$/.test(v),
	urlpath: (v) => /^\/[!-~]*$/.test(v),
	publickey: (v) =>
		/^(ssh-(rsa|ed25519)|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+/]+={0,2}( [A-Za-z0-9_.@-]+)?$/.test(
			v,
		),
	token,
	ref: token,
};

/** What a list holds: names of other entries, addresses or files. */
const itemKind = (f: Field) =>
	f.ref ? 'token' : f.key === 'notification_email' ? 'email' : 'path';

/** Why a value is not acceptable, as text or i18n key; null when it is. */
export function problem(f: Field, v: string): string | null {
	if (v === '') return f.required ? 'validate.required' : null;
	// These end the statement or the block in keepalived.conf.
	if (v.length > 2048 || /[\0\r\n{}"\\;#]/.test(v)) return 'keepalived.err_characters';
	switch (f.kind) {
		case 'bool':
			return ['0', '1'].includes(v) ? null : 'keepalived.err_choice';
		case 'flag':
			return v === '1' ? null : 'keepalived.err_choice';
		case 'enum':
			return f.choices?.includes(v) ? null : 'keepalived.err_choice';
		case 'int':
		case 'float': {
			const form = f.kind === 'int' ? /^-?(0|[1-9]\d*)$/ : /^(0|[1-9]\d*)(\.\d+)?$/;
			return form.test(v) && Number(v) >= f.min! && Number(v) <= f.max!
				? null
				: t(`keepalived.err_${f.kind}`, { min: f.min!, max: f.max! });
		}
		case 'ip':
			return ip(v) ? null : 'validate.ipaddr';
		case 'ipv4':
			return validators.ipv4(v);
		case 'ipv6':
			return validators.ipv6(v);
		case 'cidr':
			return validators.ipOrCidr(v);
		case 'list':
			return problem({ ...f, kind: itemKind(f), required: true }, v);
		default:
			return RULES[f.kind]?.(v) ? null : `keepalived.err_${f.kind}`;
	}
}

const on = (read: Read, key: string) => !['', '0'].includes(read(key));
const fetches = (read: Read) => ['HTTP_GET', 'SSL_GET'].includes(read('check'));

/** Fields that only mean something together with another one. */
const SHOWN: Record<string, (read: Read) => boolean> = {
	'ipaddress.label_suffix': (read) => read('device') !== '',
	'ipaddress.scope': (read) => read('device') !== '',
	'route.src_addr': (read) => !on(read, 'blackhole'),
	'route.gateway': (read) => !on(read, 'blackhole'),
	'route.device': (read) => !on(read, 'blackhole'),
	'route.table': (read) => !on(read, 'blackhole'),
	'peer.sync_mode': (read) => on(read, 'sync'),
	'peer.sync_dir': (read) => on(read, 'sync'),
	'peer.sync_list': (read) => on(read, 'sync'),
	'peer.ssh_port': (read) => on(read, 'sync') && read('sync_mode') === 'send',
	'peer.ssh_key': (read) => on(read, 'sync') && read('sync_mode') === 'send',
	'peer.ssh_pubkey': (read) => on(read, 'sync') && read('sync_mode') === 'receive',
	'track_script.direction': (read) => read('weight') !== '',
	'vrrp_instance.auth_pass': (read) => read('auth_type') !== '',
	// They exclude each other; one that is already set can always be switched off.
	'vrrp_instance.accept': (read) => on(read, 'accept') || !on(read, 'no_accept'),
	'vrrp_instance.no_accept': (read) => on(read, 'no_accept') || !on(read, 'accept'),
	'vrrp_instance.vmac_xmit_base': (read) => on(read, 'use_vmac'),
	'vrrp_instance.preempt_delay': (read) => !on(read, 'nopreempt'),
	'virtual_server.persistence_granularity': (read) => read('persistence_timeout') !== '',
	'virtual_server.sorry_server_port': (read) => read('sorry_server_ip') !== '',
	'real_server.connect_timeout': (read) => fetches(read) || read('check') === 'TCP_CHECK',
	'real_server.connect_port': (read) => fetches(read) || read('check') === 'TCP_CHECK',
	'real_server.misc_path': (read) => read('check') === 'MISC_CHECK',
	'real_server.url': fetches,
	'real_server.nb_get_retry': fetches,
	'real_server.delay_before_retry': fetches,
};

/** Needed whenever they are shown; keepalived skips or refuses the entry otherwise. */
const NEEDED = new Set([
	'route.device',
	'peer.sync_mode',
	'peer.sync_dir',
	'peer.ssh_key',
	'vrrp_instance.auth_pass',
	'virtual_server.sorry_server_port',
	'real_server.misc_path',
	'real_server.url',
]);

export const shown = (kind: string, f: Field, read: Read) =>
	SHOWN[`${kind}.${f.key}`]?.(read) ?? true;

/** The validator of a field: its value, and whether it may be missing. */
export const rule = (kind: string, f: Field) => (v: string) =>
	problem({ ...f, required: f.required || NEEDED.has(`${kind}.${f.key}`) }, v);

/** The same for a list as a whole. */
export const listRule = (kind: string, f: Field) => (values: string[]) =>
	values.length > 64
		? 'keepalived.err_list'
		: values.length === 0 && (f.required || NEEDED.has(`${kind}.${f.key}`))
			? 'validate.required'
			: null;
