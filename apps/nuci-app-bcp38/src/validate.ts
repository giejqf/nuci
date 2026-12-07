// SPDX-License-Identifier: Apache-2.0
export const deviceOk = (v: string) => /^[A-Za-z0-9_][A-Za-z0-9_.@-]{0,14}$/.test(v);
export function network(v: string): { start: number; end: number; canonical: string } | null {
	const p = v.split('/');
	if (p.length > 2) return null;
	const parts = p[0]!.split('.');
	if (parts.length !== 4 || parts.some((n) => !/^(0|[1-9]\d{0,2})$/.test(n) || Number(n) > 255))
		return null;
	const prefix = p.length === 2 ? p[1]! : '32';
	if (!/^\d{1,2}$/.test(prefix) || Number(prefix) > 32) return null;
	const value = parts.reduce((sum, n) => sum * 256 + Number(n), 0),
		span = 2 ** (32 - Number(prefix));
	const start = Math.floor(value / span) * span;
	return {
		start,
		end: start + span - 1,
		canonical: `${[24, 16, 8, 0].map((n) => Math.floor(start / 2 ** n) % 256).join('.')}/${Number(prefix)}`,
	};
}
export function normalize(values: string[]): string[] | null {
	if (values.length > 256) return null;
	const ranges = values.map(network);
	if (ranges.some((r) => !r)) return null;
	const sorted = ranges
			.filter((r): r is NonNullable<typeof r> => !!r)
			.sort((a, b) => a.start - b.start || b.end - a.end),
		out: typeof sorted = [];
	for (const r of sorted) {
		const previous = out.at(-1);
		if (previous && r.start <= previous.end) continue;
		out.push(r);
	}
	return out.map((r) => r.canonical);
}
export function validate(
	v: Record<string, string>,
	match: string[],
	nomatch: string[],
): string | null {
	if (!['0', '1'].includes(v.enabled ?? '') || !['0', '1'].includes(v.detect_upstream ?? ''))
		return 'bcp38.invalid';
	if ((v.enabled === '1' || !!v.interface) && !deviceOk(v.interface ?? ''))
		return 'bcp38.invalid_device';
	if (
		v.priority &&
		(!/^-?\d+$/.test(v.priority) ||
			Number(v.priority) < -2147483648 ||
			Number(v.priority) > 2147483647)
	)
		return 'bcp38.invalid_priority';
	if (normalize(match) === null || normalize(nomatch) === null) return 'bcp38.invalid_prefix';
	return null;
}
