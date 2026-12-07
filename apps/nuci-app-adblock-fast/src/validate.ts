// SPDX-License-Identifier: Apache-2.0
export function feedUrl(value: string): string | null {
	if (!value) return null;
	try {
		const u = new URL(value);
		return ['https:', 'http:'].includes(u.protocol) &&
			!!u.hostname &&
			!u.username &&
			!u.password
			? null
			: 'adblock-fast.invalid_url';
	} catch {
		return 'adblock-fast.invalid_url';
	}
}
