// SPDX-License-Identifier: Apache-2.0
//
// What tinyproxy 1.11 accepts in its generated configuration (checked against
// the binary): one line it cannot parse keeps the whole proxy from starting.
import { validators, type Validator } from '@nuci/ui';

/** Levels from quiet to talkative. */
export const LOG_LEVELS = ['Critical', 'Error', 'Warning', 'Notice', 'Connect', 'Info'];

const word = /^[A-Za-z0-9._-]{1,64}$/;

/** Users, groups, and the name and password of a proxy login. */
export const plainWord: Validator = (v) =>
	v === '' || word.test(v) ? null : 'app.tinyproxy.error.word';

export const filePath: Validator = (v) =>
	v === '' || /^\/[^\s"]+$/.test(v) ? null : 'app.tinyproxy.error.path';

export const headerName: Validator = (v) =>
	v === '' || /^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(v) ? null : 'app.tinyproxy.error.header';

/** Address, network, host name, or a domain with a leading dot. */
export const destination: Validator = (v) => {
	if (v === '' || validators.ipOrCidr(v) === null) return null;
	const name = v.startsWith('.') ? v.slice(1) : v;
	return name !== '' && !/^[0-9.]+$/.test(name) && validators.hostname(name) === null
		? null
		: 'app.tinyproxy.error.target';
};

/** [socks4|socks5 ][user:password@]host:port; tinyproxy cannot parse IPv6 here. */
export const upstreamProxy: Validator = (v) => {
	if (v === '') return null;
	const m = /^(?:socks[45] )?(?:[^\s:"]+:[^\s@"]+@)?([A-Za-z0-9._-]+):([0-9]{1,5})$/.exec(v);
	return m && validators.port(m[2]!) === null ? null : 'app.tinyproxy.error.via';
};

/** Rows of the statistics page: OpenWrt's template, then the page built into tinyproxy. */
const STATS: Record<string, string> = {
	'open connections': 'open',
	'total requests': 'requests',
	'bad connections': 'bad',
	'denied connections': 'denied',
	'refused (high load)': 'refused',
	'number of open connections': 'open',
	'number of requests': 'requests',
	'number of bad connections': 'bad',
	'number of denied connections': 'denied',
	'number of refused connections due to high load': 'refused',
};

export function statKey(label: string): string | null {
	const key = STATS[label.trim().toLowerCase()];
	return key ? `app.tinyproxy.stats.${key}` : null;
}

/** User name of the option "name password". */
export function loginUser(value: unknown): string {
	return typeof value === 'string' ? (value.trim().split(/\s+/)[0] ?? '') : '';
}
