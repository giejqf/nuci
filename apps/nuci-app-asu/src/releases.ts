// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';
import type { CheckSummary } from './api';

/** Compares release numbers; "-rcN" sorts before the release itself. */
export function compareReleases(a: string, b: string): number {
	const parse = (v: string) => {
		const [num = '', rc] = v.split('-rc');
		return { parts: num.split('.').map(Number), rc: rc === undefined ? Infinity : Number(rc) };
	};
	const x = parse(a);
	const y = parse(b);
	for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
		const d = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);
		if (d) return d;
	}
	return x.rc === y.rc ? 0 : x.rc - y.rc;
}

/** Releases the build service offers that are newer than the installed one, newest first. */
export function newerReleases(check: CheckSummary | null): string[] {
	const from = check?.from?.version;
	if (!check || !from || from.includes('SNAPSHOT')) return [];
	return Object.values(check.branches)
		.flatMap((b) => b.versions)
		.filter((v) => !v.includes('SNAPSHOT') && compareReleases(v, from) > 0)
		.sort((a, b) => compareReleases(b, a));
}

export const serverUrl: Validator = (v) =>
	v === '' ||
	/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[^\s'"]*)?$/.test(v) ||
	/^https?:\/\/\[[0-9A-Fa-f:]+\](:\d{1,5})?(\/[^\s'"]*)?$/.test(v)
		? null
		: 'asu.invalid_url';
