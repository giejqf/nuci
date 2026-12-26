// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

const isControl = (c: string) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127;

/** An absolute path of a file. */
export const path: Validator = (v) =>
	!v ||
	(v.startsWith('/') && v !== '/' && !v.split('/').includes('..') && ![...v].some(isControl))
		? null
		: 'openlist.invalid_path';

export const url: Validator = (v) => {
	if (!v) return null;
	try {
		const u = new URL(v);
		return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
			? null
			: 'openlist.invalid_url';
	} catch {
		return 'openlist.invalid_url';
	}
};

/** OpenList's site_url: a whole URL, or only the path behind a reverse proxy. */
export const siteUrl: Validator = (v) => (/^\/[A-Za-z0-9._~/-]*$/.test(v) ? null : url(v));

export const socketMode: Validator = (v) =>
	!v || /^[0-7]{3,4}$/.test(v) ? null : 'openlist.invalid_mode';

/** Table names are the prefix plus a fixed name. */
export const tablePrefix: Validator = (v) =>
	/^[A-Za-z0-9_]{0,32}$/.test(v) ? null : 'openlist.invalid_prefix';

/** A port option that is "-1" while its listener is off. */
export const isListening = (port: string | undefined, fallback: string): boolean =>
	(port || fallback) !== '-1';

/** A navigation link only, using the saved listener and the router's current host. */
export function webUrl(
	hostname: string,
	http: string,
	https: string,
	force: boolean,
): string | null {
	const secure = http === '-1' || (force && https !== '-1');
	const port = secure ? https : http;
	if (!port || port === '-1' || validators.port(port)) return null;
	try {
		const url = new URL(`${secure ? 'https' : 'http'}://${hostname}`);
		url.port = port;
		return url.href;
	} catch {
		return null;
	}
}
