// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import definitions from './fields.json';
export const fields = definitions;
export const groups = ['general', 'network', 'portal', 'radius', 'mac'];
export const nameOk = (v: string) => /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(v);
export const choices: Record<string, string[]> = {
	bool: ['', '0', '1'],
	ipv6mode: ['', '6and4', '4to6', '6to4'],
};
export function validate(kind: string, v: string): boolean {
	if (!v) return true;
	if (new TextEncoder().encode(v).length > 2048 || v.includes('\0') || /[\r\n"\\]/.test(v))
		return false;
	if (choices[kind]) return choices[kind].includes(v);
	if (kind === 'int' || kind === 'port')
		return /^\d+$/.test(v) && Number(v) <= (kind === 'port' ? 65535 : 4294967295);
	if (kind === 'ip') return validators.ipaddr(v) === null && !v.includes(':');
	if (kind === 'host')
		return (
			validators.hostname(v) === null || (validators.ipaddr(v) === null && !v.includes(':'))
		);
	if (kind === 'cidr') {
		const a = v.split('/');
		return (
			a.length === 2 &&
			validators.ipaddr(a[0]!) === null &&
			!a[0]!.includes(':') &&
			/^\d{1,2}$/.test(a[1]!) &&
			Number(a[1]) <= 32
		);
	}
	if (kind === 'device') return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(v);
	if (kind === 'name') return nameOk(v);
	if (kind === 'path')
		return (
			/^\/[A-Za-z0-9_./+-]+$/.test(v) && !v.split('/').some((x) => x === '.' || x === '..')
		);
	if (kind === 'url') {
		try {
			return ['http:', 'https:'].includes(new URL(v).protocol);
		} catch {
			return false;
		}
	}
	if (kind === 'mac' || kind === 'macs')
		return v
			.split(',')
			.every((m) => /^(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/.test(m.trim()));
	if (kind === 'csv') return v.split(',').every((x) => /^[A-Za-z0-9_.:/-]+$/.test(x.trim()));
	return true;
}
export function invalid(values: Record<string, string>): string | null {
	for (const f of fields) if (!validate(f.kind, values[f.key] ?? '')) return f.key;
	if (values.network && values.dhcpif) return 'network';
	if (values.dhcpstart && values.dhcpend && Number(values.dhcpstart) > Number(values.dhcpend))
		return 'dhcpend';
	if (values.disabled !== '1' && (!values.tundev || (!values.dhcpif && !values.network)))
		return 'dhcpif';
	return null;
}

export function managedHook(key: string, value: string): string {
	if (key === 'ipup' && value === '/etc/chilli/up.sh') return '/usr/libexec/nuci/coovachilli-up';
	if (key === 'ipdown' && value === '/etc/chilli/down.sh')
		return '/usr/libexec/nuci/coovachilli-down';
	return value;
}
