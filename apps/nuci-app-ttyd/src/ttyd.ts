// SPDX-License-Identifier: Apache-2.0

export function resolveTerminalUrl(
	hostname: string,
	portRaw: string,
	ssl: boolean,
	urlOverride: string,
): { url: string | null; reason?: 'random_port' | 'invalid_url' } {
	const override = urlOverride.trim();
	if (override) {
		if (override.startsWith('http://') || override.startsWith('https://')) {
			return { url: override };
		}
		return { url: null, reason: 'invalid_url' };
	}
	const port = portRaw.trim() || '7681';
	if (port === '0') return { url: null, reason: 'random_port' };
	const proto = ssl ? 'https' : 'http';
	return { url: `${proto}://${hostname}:${port}` };
}

export function parseClientOptions(raw: string): string[] {
	return raw
		.split(/[\r\n,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}
