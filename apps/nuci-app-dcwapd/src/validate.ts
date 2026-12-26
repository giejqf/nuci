// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

export const protocols = ['*', 'any', 'any4', 'any6', 'tcp', 'tcp4', 'tcp6', 'udp', 'udp4', 'udp6'];

/** Native options hold several names in one string. */
export const words = (v: unknown): string[] =>
	typeof v === 'string' ? v.trim().split(/\s+/).filter(Boolean) : [];

export const deviceValid = (v: string) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(v);

/** `*`, an address, a prefix or a range; IPv6 in brackets, as the kernel module reads it. */
export function ipValid(v: string): boolean {
	if (v === '*') return true;
	const six = v.startsWith('[') && v.endsWith(']');
	const [address = '', prefix, ...rest] = (six ? v.slice(1, -1) : v).split('/');
	const range = address.split('-');
	if (rest.length || range.length > 2 || (prefix !== undefined && range.length > 1)) return false;
	const valid = six ? validators.ipv6 : validators.ipv4;
	if (!range.every((ip) => ip !== '' && valid(ip) === null)) return false;
	return prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= (six ? 128 : 32));
}

function portsValid(v: string): boolean {
	if (v === '*') return true;
	const ends = v.split('-');
	return (
		ends.length <= 2 &&
		ends.every((p) => /^\d{1,5}$/.test(p) && Number(p) <= 65535) &&
		Number(ends[0]) <= Number(ends.at(-1))
	);
}

// The same rules as rpcd/lib/nuci/app/dcwapd.uc, which decides whether the daemon may start.
const RULES = {
	name: (v: string) => /^[A-Za-z0-9_]{1,23}$/.test(v),
	tmpdir: (v: string) => /^\/tmp\/[A-Za-z0-9_-]{1,64}$/.test(v),
	ssid: (v: string) => !/[\r\n\0]/.test(v) && new TextEncoder().encode(v).length <= 32,
	bridge: deviceValid,
	interfaces: deviceValid,
	mac: (v: string) => v === '*' || /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(v),
	packet_size: (v: string) => v === '*' || (/^\d{1,5}$/.test(v) && Number(v) <= 65535),
	source_ip: ipValid,
	source_port: portsValid,
	dest_port: portsValid,
};

export const check =
	(rule: keyof typeof RULES): Validator =>
	(v) =>
		v === '' || RULES[rule](v) ? null : `dcwapd.err_${rule}`;
