// SPDX-License-Identifier: Apache-2.0

/** Multicast scopes omcproxy accepts, widest first; it proxies the chosen one and wider. */
export const SCOPES = ['global', 'organization', 'site', 'admin', 'realm'] as const;

/** Networks to choose from, with stored ones that no longer exist. */
export const networkChoices = (networks: string[], stored: string[]) =>
	[...new Set([...networks, ...stored])]
		.filter((n) => n !== '')
		.map((n) => ({ value: n, label: n }));

/** The init script skips a proxy that has nothing to forward to. */
export const hasDownlink = (downlinks: string[]): string | null =>
	downlinks.length ? null : 'omcproxy.err_downlink';
