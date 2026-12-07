// SPDX-License-Identifier: Apache-2.0
export const idOk = (s: string) => /^[A-Za-z0-9_]{1,32}$/.test(s);
export const deviceOk = (s: string) => /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,14}$/.test(s);
export const ledOk = (s: string) => /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/.test(s);
export const integer = (s: string, low: number, high: number) =>
	/^-?(0|[1-9]\d{0,9})$/.test(s) && Number(s) >= low && Number(s) <= high;
export function arithmetic(offset: string, factor: string) {
	if (!integer(offset, -2147483647, 2147483547) || !integer(factor, -2147483648, 2147483647))
		return false;
	return [-1, 100].every((q) => {
		const n = (q + Number(offset)) * Number(factor);
		return n >= -2147483648 && n <= 2147483647;
	});
}
export const brightness = (q: number, min: number, max: number, offset: number, factor: number) =>
	q < min || q > max ? 0 : Math.max(0, Math.min(255, (q + offset) * factor));
export const monitorFields = ['dev', 'refresh', 'threshold'] as const;
export const profileFields = [
	'name',
	'sysfs',
	'iface',
	'minq',
	'maxq',
	'offset',
	'factor',
] as const;
export function validate(kind: string, values: Record<string, string>): string | null {
	if (kind === 'monitor') {
		if (!deviceOk(values.dev ?? '')) return 'dev';
		if (!integer(values.refresh ?? '', 10000, 60000000)) return 'refresh';
		if (!integer(values.threshold ?? '', 0, 100)) return 'threshold';
	} else {
		if (!ledOk(values.sysfs ?? '')) return 'sysfs';
		if (!idOk(values.iface ?? '')) return 'iface';
		if (!integer(values.minq ?? '', 0, 100)) return 'minq';
		if (!integer(values.maxq ?? '', 0, 100) || Number(values.minq) > Number(values.maxq))
			return 'maxq';
		if (!arithmetic(values.offset ?? '', values.factor ?? '')) return 'arithmetic';
	}
	return null;
}
