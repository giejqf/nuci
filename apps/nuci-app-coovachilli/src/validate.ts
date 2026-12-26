// SPDX-License-Identifier: Apache-2.0
// What the native init script and chilli accept; nuci.coovachilli checks it again.
import { validators, type Validator } from '@nuci/ui';
import definitions from './fields.json';

export const fields = definitions;
export const groups = ['general', 'network', 'portal', 'radius', 'mac'];
/** Always visible in the editor, above the groups. */
export const BASIC = ['disabled', 'tundev', 'dhcpif', 'network'];
export const IPV6_MODES = ['6and4', '4to6', '6to4'];
/** Kinds that hold several values, separated by commas. */
export const LISTS = ['csv', 'macs'];
export type Values = Record<string, string>;

export const instanceName: Validator = (v) =>
	/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(v) ? null : 'coovachilli.invalid_name';

const pattern =
	(re: RegExp, message: string): Validator =>
	(v) =>
		re.test(v) ? null : message;
const each =
	(re: RegExp, message: string): Validator =>
	(v) =>
		v.split(',').every((x) => re.test(x.trim())) ? null : message;

const KINDS: Record<string, Validator> = {
	bool: pattern(/^(0|1|true|false)$/, 'coovachilli.invalid_text'),
	ipv6mode: (v) => (IPV6_MODES.includes(v) ? null : 'coovachilli.invalid_text'),
	int: validators.integer(0, 4294967295),
	port: (v) => (v === '0' ? null : validators.port(v)),
	ip: validators.ipv4,
	host: (v) => (validators.ipv4(v) && validators.hostname(v) ? 'coovachilli.invalid_host' : null),
	device: pattern(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/, 'coovachilli.invalid_device'),
	name: instanceName,
	cidr: (v) => (v.includes('/') ? validators.cidr4(v) : 'validate.cidr4'),
	path: (v) =>
		/^\/[A-Za-z0-9_./+-]+$/.test(v) && !v.split('/').some((x) => x === '.' || x === '..')
			? null
			: 'coovachilli.invalid_path',
	url: (v) => {
		try {
			return ['http:', 'https:'].includes(new URL(v).protocol) && !/\s/.test(v)
				? null
				: 'coovachilli.invalid_url';
		} catch {
			return 'coovachilli.invalid_url';
		}
	},
	mac: pattern(/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i, 'coovachilli.invalid_mac'),
	macs: each(/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i, 'coovachilli.invalid_mac'),
	csv: each(/^[A-Za-z0-9_.:/-]+$/, 'coovachilli.invalid_csv'),
};

/** The rule for one kind of field. The init script quotes values without escaping. */
export const rule =
	(kind: string): Validator =>
	(v) =>
		v === ''
			? null
			: v.includes('\0') || /[\r\n"\\]/.test(v) || new TextEncoder().encode(v).length > 2048
				? 'coovachilli.invalid_text'
				: (KINDS[kind]?.(v) ?? null);

/** Why a field does not fit the rest of the instance. */
export function sectionError(key: string, values: Values): string | null {
	const enabled = !['1', 'true'].includes(values.disabled ?? '');
	const { tundev, dhcpif, network, dhcpstart, dhcpend } = values;
	if (key === 'tundev') return enabled && !tundev ? 'validate.required' : null;
	if (key === 'dhcpif' || key === 'network') {
		if (dhcpif && network) return 'coovachilli.device_or_network';
		return enabled && !dhcpif && !network ? 'coovachilli.device_required' : null;
	}
	if (key === 'dhcpstart' || key === 'dhcpend')
		return dhcpstart && dhcpend && Number(dhcpstart) > Number(dhcpend)
			? 'coovachilli.invalid_range'
			: null;
	return null;
}

/** The first field that keeps the service from starting. */
export function invalid(values: Values): string | null {
	return (
		fields.find((f) => rule(f.kind)(values[f.key] ?? '') || sectionError(f.key, values))?.key ??
		null
	);
}

/** NuCI's hook in place of the package's own one; anything else stays. */
export function managedHook(key: string, value: string): string {
	if (key === 'ipup' && value === '/etc/chilli/up.sh') return '/usr/libexec/nuci/coovachilli-up';
	if (key === 'ipdown' && value === '/etc/chilli/down.sh')
		return '/usr/libexec/nuci/coovachilli-down';
	return value;
}
