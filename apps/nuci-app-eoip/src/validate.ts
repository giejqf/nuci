// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
export const fields = ['name', 'idtun', 'dst'] as const;
export function validate(key: string, value: string): string | null {
	if (!value) return 'eoip.invalid';
	if (key === 'dst') return validators.ipv4(value) === null ? null : 'eoip.invalid';
	const max = key === 'name' ? 9999999999 : key === 'vlan' ? 4094 : 65535;
	return /^(0|[1-9][0-9]*)$/.test(value) &&
		value.length <= 10 &&
		Number(value) >= (key === 'name' ? 0 : 1) &&
		Number(value) <= max
		? null
		: 'eoip.invalid';
}
export function conflicts(
	rows: { section: string; enabled: boolean; name: string; id: string; vlans: string[] }[],
): boolean {
	const names = new Set<string>(),
		ids = new Set<string>();
	let total = 0;
	if (rows.length > 16) return true;
	for (const row of rows) {
		if (!row.enabled) continue;
		if (
			names.has(row.name) ||
			ids.has(row.id) ||
			row.vlans.length > 32 ||
			new Set(row.vlans).size !== row.vlans.length
		)
			return true;
		names.add(row.name);
		ids.add(row.id);
		total += row.vlans.length;
		if (
			row.vlans.some(
				(v) => validate('vlan', v) !== null || ('zeoip' + row.name + '.' + v).length > 15,
			)
		)
			return true;
	}
	return total > 64;
}
