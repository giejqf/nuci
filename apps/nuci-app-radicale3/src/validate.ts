// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

const DEFAULT_PORT = '5232';

/** "address:port" or "[ipv6]:port", as in Radicale's `hosts`. */
export const hostPort: Validator = (v) => {
	if (v === '') return null;
	const m = /^(?:\[([^\]]+)\]|([^:[\]]+)):([0-9]+)$/.exec(v);
	const address = m?.[1] ? validators.ipv6(m[1]) : validators.hostname(m?.[2] ?? ' ');
	return !m || address || validators.port(m[3]!) ? 'app.radicale3.err.hostPort' : null;
};

/** Seconds; Radicale reads them as a decimal number. */
export const decimal: Validator = (v) =>
	v === '' || /^[0-9]{1,9}(\.[0-9]{1,3})?$/.test(v) ? null : 'app.radicale3.err.decimal';

export const absolutePath: Validator = (v) =>
	v === '' ||
	(v.startsWith('/') &&
		!v.split('/').includes('..') &&
		![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
		? null
		: 'app.radicale3.err.path';

/** Apache's SSLProtocol syntax, e.g. "ALL -SSLv3 -TLSv1"; anything else stops the server. */
export const tlsProtocols: Validator = (v) =>
	v === '' ||
	/^[-+]?(ALL|SSLv[23]|TLSv1(\.[1-3])?)(\s+[-+]?(ALL|SSLv[23]|TLSv1(\.[1-3])?))*$/.test(v)
		? null
		: 'app.radicale3.err.protocol';

export const charset: Validator = (v) =>
	v === '' || /^[A-Za-z][A-Za-z0-9._-]{0,39}$/.test(v) ? null : 'app.radicale3.err.charset';

/** Mail addresses are common login names; ":" would end the name in the htpasswd file. */
export function username(taken: string[]): Validator {
	return (v) => {
		if (!/^[A-Za-z0-9_][A-Za-z0-9._@+-]{0,127}$/.test(v)) return 'app.radicale3.err.userChars';
		return taken.includes(v) ? 'app.radicale3.err.userDuplicate' : null;
	};
}

/** /var and /tmp are in memory on OpenWrt; Radicale's default folder is below /var. */
export const isVolatile = (folder: string): boolean => /^(\/(var|tmp)(\/|$)|$)/.test(folder);

/** Address of the web interface, or null while it listens on loopback only. */
export function webLink(hosts: string[], ssl: boolean, routerHost: string): string | null {
	for (const entry of hosts) {
		const m = /^(\[[^\]]+\]|[^:]+)(?::([0-9]+))?$/.exec(entry.trim());
		const address = m?.[1];
		if (!address || /^(127\.|localhost$|\[::1\]$)/.test(address)) continue;
		const any = address === '0.0.0.0' || address === '[::]';
		return `${ssl ? 'https' : 'http'}://${any ? routerHost : address}:${m[2] ?? DEFAULT_PORT}/`;
	}
	return null;
}
