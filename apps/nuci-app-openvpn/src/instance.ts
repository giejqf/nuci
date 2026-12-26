// SPDX-License-Identifier: Apache-2.0
//
// What a section of /etc/config/openvpn is: the kinds of instance and the
// options a new one of each kind starts with.

type UciValue = string | string[];
export type Role = 'client' | 'server' | 'file' | 'custom';
export type Get = (option: string) => UciValue | undefined;

export const flag = (v: UciValue | undefined) =>
	['1', 'true', 'yes', 'on', 'enabled'].includes(String(v ?? ''));

/** The init script starts an instance when either spelling is set. */
export const isEnabled = (get: Get) => flag(get('enabled')) || flag(get('enable'));

export const roleOf = (get: Get): Role =>
	get('config')
		? 'file'
		: flag(get('client'))
			? 'client'
			: get('server') || get('server_bridge')
				? 'server'
				: 'custom';

const COMMON = { dev: 'tun', proto: 'udp', persist_tun: '1', verb: '3', user: 'nobody' };
const DEFAULTS: Record<Role, Record<string, string>> = {
	client: {
		...COMMON,
		client: '1',
		nobind: '1',
		resolv_retry: 'infinite',
		remote_cert_tls: 'server',
		ca: '/etc/openvpn/ca.crt',
		cert: '/etc/openvpn/client.crt',
		key: '/etc/openvpn/client.key',
	},
	server: {
		...COMMON,
		port: '1194',
		server: '10.8.0.0 255.255.255.0',
		topology: 'subnet',
		dh: 'none',
		keepalive: '10 120',
		ca: '/etc/openvpn/ca.crt',
		cert: '/etc/openvpn/server.crt',
		key: '/etc/openvpn/server.key',
	},
	file: { config: '/etc/openvpn/client.ovpn' },
	custom: {},
};
/** Options that make an instance what it is. */
const DEFINING = ['client', 'server', 'server_bridge', 'config'];

export const newInstance = (): Record<string, UciValue> => ({ enabled: '0', ...DEFAULTS.client });

/** Edits that turn an instance into another kind; what the user has changed stays. */
export function roleChange(get: Get, to: Role, config?: string): Record<string, string | null> {
	const out: Record<string, string | null> = {};
	for (const [option, value] of Object.entries(DEFAULTS[roleOf(get)]))
		if (get(option) === value) out[option] = null;
	for (const option of DEFINING) if (get(option) !== undefined) out[option] = null;
	for (const [option, value] of Object.entries(DEFAULTS[to]))
		if (get(option) === undefined || out[option] === null)
			out[option] = option === 'config' && config ? config : value;
	for (const [option, value] of Object.entries(out))
		if (get(option) === value) delete out[option];
	return out;
}

/** The file of a configuration, the port of a server, the servers of a client. */
export function endpoint(get: Get): string {
	const role = roleOf(get);
	if (role === 'file') return String(get('config')).replace(/^.*\//, '');
	if (role === 'server') return `${get('proto') ?? 'udp'} ${get('port') ?? '1194'}`;
	const remote = get('remote');
	return (Array.isArray(remote) ? remote.join(', ') : remote) || '—';
}
