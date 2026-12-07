// SPDX-License-Identifier: Apache-2.0
export const idOk = (v: string) => /^[a-z][a-z0-9_]{0,23}$/.test(v);
export const pathOk = (v: string) =>
	v.length <= 512 &&
	/^\/(?:bin|sbin|usr\/bin|usr\/sbin|usr\/libexec|etc\/nuci\/commands)\/[A-Za-z0-9_./+-]+$/.test(
		v,
	) &&
	!v.split('/').some((x) => x === '.' || x === '..');
export function parseArgs(v: string): string[] | null {
	try {
		const a: unknown = JSON.parse(v);
		if (!Array.isArray(a) || a.length > 32) return null;
		let total = 0;
		for (const x of a) {
			if (
				typeof x !== 'string' ||
				new TextEncoder().encode(x).length > 2048 ||
				x.includes('\0') ||
				/[\r\n]/.test(x)
			)
				return null;
			total += new TextEncoder().encode(x).length;
		}
		return total <= 8192 ? (a as string[]) : null;
	} catch {
		return null;
	}
}
