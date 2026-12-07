// SPDX-License-Identifier: Apache-2.0

export function mwToDbm(mw: number | null | undefined): number | null {
	if (mw == null || mw <= 0) return null;
	return 10 * Math.log10(mw);
}

export function formatDateCode(code: string | null | undefined): string {
	if (!code) return '—';
	const m = /^(\d{2})(\d{2})(\d{2})/.exec(code.trim());
	if (!m) return code.trim();
	return `20${m[1]}-${m[2]}-${m[3]}`;
}

export function formatMetric(val: number | null | undefined, unit: string, decimals = 1): string {
	if (val == null || Number.isNaN(val)) return '—';
	return `${val.toFixed(decimals)} ${unit}`;
}

export function activeFlagKeys(flags: Record<string, boolean> | undefined): string[] {
	if (!flags) return [];
	return Object.entries(flags)
		.filter(([, v]) => Boolean(v))
		.map(([k]) => k);
}
