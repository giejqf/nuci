// SPDX-License-Identifier: Apache-2.0

/** The UCI options hold values that end up in the arguments of hbbs and hbbr. */
export const key = (value: string): string | null =>
	// `_` and `-` stand for the server's own key pair.
	/^([_-]|[A-Za-z0-9+/=]*)$/.test(value) ? null : 'app.rustdesk.err.key';

export function url(value: string): string | null {
	if (!value) return null;
	try {
		const u = new URL(value);
		return ['http:', 'https:'].includes(u.protocol) && !/[\s'"\\<>`]/.test(value)
			? null
			: 'app.rustdesk.err.url';
	} catch {
		return 'app.rustdesk.err.url';
	}
}

/** The backend takes one IPv4 network, not a list. */
export function network(value: string): string | null {
	if (!value) return null;
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(value);
	return m && m.slice(1, 5).every((n) => Number(n) <= 255) && Number(m[5]) <= 32
		? null
		: 'app.rustdesk.err.network';
}

/** `name`, `address` or `name:port`; lists are passed on separated by commas. */
export function server(value: string): string | null {
	const m = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(?::(\d{1,5}))?$/.exec(value);
	const port = m?.[2] === undefined ? 1 : Number(m[2]);
	return m && port >= 1 && port <= 65535 ? null : 'app.rustdesk.err.host';
}

/** hbbr reads its limits as decimal numbers and ignores everything else. */
export const positive = (value: string): string | null =>
	value === '' || (/^\d{1,7}(\.\d{1,3})?$/.test(value) && Number(value) > 0)
		? null
		: 'app.rustdesk.err.positive';

/** The ports to open in the firewall: hbbs also uses the ones next to its own. */
export function ports(id: string, relay: string): { tcp: string; udp: string } {
	const p = Number(id) || 21116;
	const r = Number(relay) || 21117;
	return { tcp: [p - 1, p, r, p + 2, r + 2].sort((a, b) => a - b).join(', '), udp: String(p) };
}
