// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

/** Limits of the backend: rules, and excluded networks besides its own. */
export const MAX_RULES = 32;
export const MAX_EXCLUDED = 122;

export const device: Validator = (v) =>
	/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,14}$/.test(v) && v !== 'lo' ? null : 'antiblock.invalid_device';
export const subnet: Validator = (v) => {
	if (!v) return null;
	const p = v.split('/');
	return p.length === 2 && Number(p[1]) >= 1 && validators.cidr4(v) === null
		? null
		: 'antiblock.invalid_subnet';
};
export const source: Validator = (v) => {
	if (
		!v ||
		v.length > 1024 ||
		[...v].some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127)
	)
		return 'antiblock.invalid_source';
	if (v.startsWith('/'))
		return v.length > 1 &&
			!v.endsWith('/') &&
			!v.split('/').some((c) => c === '..' || c === '.')
			? null
			: 'antiblock.invalid_source';
	if (!/^https?:\/\//.test(v)) return 'antiblock.invalid_source';
	try {
		const u = new URL(v);
		return u.hostname && !u.username && !u.password ? null : 'antiblock.invalid_source';
	} catch {
		return 'antiblock.invalid_source';
	}
};
export function managedName(value: string): string | null {
	const m = /^\/etc\/antiblock\/([A-Za-z0-9][A-Za-z0-9_.-]*\.txt)$/.exec(value);
	return m?.[1] && m[1].length <= 64 ? m[1] : null;
}
export const domainText: Validator = (value) => {
	if (value.length > 32768) return 'antiblock.too_large';
	for (const line of value.split('\n')) {
		const v = line.trim().toLowerCase();
		if (!v) continue;
		if (
			v.length > 253 ||
			!v.split('.').every((label) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
		)
			return 'antiblock.invalid_domain';
	}
	return null;
};
