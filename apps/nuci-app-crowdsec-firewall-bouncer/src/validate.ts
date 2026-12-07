// SPDX-License-Identifier: Apache-2.0
import definitions from './fields.json';
export const fields = definitions;
export const choices: Record<string, string[]> = {
	bool: ['', '0', '1'],
	action: ['', 'drop', 'reject'],
	level: ['', 'trace', 'debug', 'info', 'warn', 'error'],
};
export function validate(kind: string, v: string): string | null {
	const bad = 'crowdsec-firewall-bouncer.invalid';
	if (!v) return null;
	if (new TextEncoder().encode(v).length > 1024 || v.includes('\0') || /[\r\n]/.test(v))
		return bad;
	if (choices[kind]) return choices[kind].includes(v) ? null : bad;
	if (kind === 'secret') return new TextEncoder().encode(v).length <= 512 ? null : bad;
	if (kind === 'chain') return /^[A-Za-z_][A-Za-z0-9_-]{0,31}$/.test(v) ? null : bad;
	if (kind === 'device') return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(v) ? null : bad;
	if (kind === 'priority')
		return /^-?\d{1,3}$/.test(v) && Number(v) >= -300 && Number(v) <= 300 ? null : bad;
	if (kind === 'duration') {
		const m = /^(\d+)(ms|s|m|h)$/.exec(v),
			f: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600 };
		return m && Number(m[1]) * f[m[2]!]! >= 1 && Number(m[1]) * f[m[2]!]! <= 86400 ? null : bad;
	}
	if (kind === 'int') return /^\d+$/.test(v) && Number(v) <= 4096 ? null : bad;
	if (kind === 'url') {
		try {
			const u = new URL(v);
			return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.hash
				? null
				: bad;
		} catch {
			return bad;
		}
	}
	return v.length <= 64 && !/["\\]/.test(v) ? null : bad;
}
