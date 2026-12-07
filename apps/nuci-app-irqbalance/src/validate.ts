// SPDX-License-Identifier: Apache-2.0
export function positive(v: string): string | null {
	return !v || (/^[0-9]{1,10}$/.test(v) && Number(v) >= 1 && Number(v) <= 2147483647)
		? null
		: 'irqbalance.invalid_positive';
}
export function cpus(v: string, known: number[]): string | null {
	if (!v) return null;
	const values = v.split(',');
	if (
		values.length > 256 ||
		values.some((n) => !/^\d{1,4}$/.test(n) || !known.includes(Number(n)))
	)
		return 'irqbalance.invalid_cpu';
	return new Set(values.map(Number)).size >= known.length ? 'irqbalance.all_cpus' : null;
}
export function irq(v: string): string | null {
	return !v || (/^\d{1,10}$/.test(v) && Number(v) <= 2147483647)
		? null
		: 'irqbalance.invalid_irq';
}
