// SPDX-License-Identifier: Apache-2.0
export function mask(value: string, max: number): number | null {
	if (!/^(0[xX][0-9a-fA-F]{1,8}|0|[1-9]\d{0,9})$/.test(value)) return null;
	const n = Number(value);
	return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
}
export const fields = ['name', 'sysfs', 'trigger', 'port_mask', 'speed_mask'] as const;
export const ports = (value: string) => {
	const n = mask(value, 4294967295) ?? 0;
	return Array.from({ length: 32 }, (_, bit) => bit).filter(
		(bit) => Math.floor(n / 2 ** bit) % 2 === 1,
	);
};
export function validate(v: Record<string, string>): string | null {
	if (!/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/.test(v.sysfs ?? '')) return 'sysfs';
	if (!['switch0', 'switch1'].includes(v.trigger ?? '')) return 'trigger';
	for (const f of ['port_mask', 'speed_mask'])
		if (v[f] && mask(v[f]!, f === 'port_mask' ? 4294967295 : 255) === null) return f;
	return null;
}
