// SPDX-License-Identifier: Apache-2.0
// What the native daemon and the kernel accept; nuci.eoip checks it again.
import { validators, type Validator } from '@nuci/ui';

export interface Row {
	section: string;
	enabled: boolean;
	name: string;
	id: string;
	vlans: string[];
}

/** Linux device names have at most 15 characters. */
const tooLong = (name: string, vlan = '') => `zeoip${name}${vlan && `.${vlan}`}`.length > 15;
const canonical = (v: string, min: number, max: number) =>
	/^(0|[1-9][0-9]*)$/.test(v) && v.length <= 10 && Number(v) >= min && Number(v) <= max;

/** The number after "zeoip". `taken`: the other enabled tunnels. */
export const suffix =
	(taken: string[], vlans: string[]): Validator =>
	(v) =>
		!canonical(v, 0, 9999999999)
			? 'eoip.name_invalid'
			: taken.includes(v)
				? 'eoip.name_taken'
				: tooLong(v) || vlans.some((vlan) => tooLong(v, vlan))
					? 'eoip.name_too_long'
					: null;

export const tunnelId =
	(taken: string[]): Validator =>
	(v) =>
		!canonical(v, 1, 65535) ? 'eoip.id_invalid' : taken.includes(v) ? 'eoip.id_taken' : null;

export const destination: Validator = validators.all(validators.required, validators.ipv4);

export const vlanId =
	(name: string, vlans: string[]): Validator =>
	(v) =>
		!canonical(v, 1, 4094) || vlans.filter((other) => other === v).length > 1
			? 'eoip.vlan_invalid'
			: tooLong(name, v)
				? 'eoip.vlan_too_long'
				: null;

/** The first number from 1 that no tunnel uses. */
export function nextFree(used: string[]): string {
	let i = 1;
	while (used.includes(String(i))) i++;
	return String(i);
}

/** What only shows across tunnels, or in settings made elsewhere. */
export function conflicts(rows: Row[]): string | null {
	const on = rows.filter((r) => r.enabled);
	if (rows.length > 16) return 'eoip.too_many';
	for (const key of ['name', 'id'] as const)
		if (new Set(on.map((r) => r[key])).size !== on.length) return 'eoip.duplicates';
	if (on.some((r) => r.vlans.length > 32) || on.reduce((sum, r) => sum + r.vlans.length, 0) > 64)
		return 'eoip.too_many_vlans';
	return on.some((r) => r.vlans.some((v) => vlanId(r.name, r.vlans)(v)))
		? 'eoip.vlan_conflict'
		: null;
}
