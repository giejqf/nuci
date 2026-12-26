// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

export const LOG_ON_SUCCESS = ['PID', 'HOST', 'USERID', 'EXIT', 'DURATION', 'TRAFFIC'] as const;
export const LOG_ON_FAILURE = ['HOST', 'USERID', 'ATTEMPT'] as const;
/** Every flag of xinetd 2.3.15 except the address family, which has its own switch. */
export const FLAGS = [
	'NODELAY',
	'KEEPALIVE',
	'NAMEINARGS',
	'NOLIBWRAP',
	'NORETRY',
	'IDONLY',
	'INTERCEPT',
	'SENSOR',
	'REUSE',
] as const;

const FAMILIES = ['IPv4', 'IPv6'];

/** The other flags of a service (`flags` is one uci option for all of them). */
export const otherFlags = (flags: string[]) => flags.filter((f) => !FAMILIES.includes(f));
/** IPv4 and IPv6 together disable a service, so the switch replaces one with the other. */
export const withIpv6 = (flags: string[], on: boolean) =>
	on ? [...otherFlags(flags), 'IPv6'] : flags.filter((f) => f !== 'IPv6');
export const withOtherFlags = (flags: string[], others: string[]) => [
	...others,
	...flags.filter((f) => FAMILIES.includes(f)),
];

const pattern =
	(re: RegExp, key: string): Validator =>
	(v) =>
		v === '' || re.test(v) ? null : key;

// The init script copies every value into xinetd.conf with `echo -e`: a
// backslash there can start a new line, and one bad line breaks the service.

export const serviceName = pattern(/^[A-Za-z0-9_-]{1,48}$/, 'app.xinetd.invalid_name');
export const serverPath = pattern(/^\/[^\s\\]+$/, 'app.xinetd.invalid_path');
export const serverArgs = pattern(/^[^\\]+$/, 'app.xinetd.invalid_args');
export const userName = pattern(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/, 'app.xinetd.invalid_user');
export const instances = pattern(/^(UNLIMITED|[1-9][0-9]{0,6})$/, 'app.xinetd.invalid_instances');
export const cps = pattern(/^[1-9][0-9]{0,6} [1-9][0-9]{0,6}$/, 'app.xinetd.invalid_cps');
/** Address, network, host or domain name, or a last octet in braces: 10.0.0.{1,5}. */
export const client = pattern(
	/^[A-Za-z0-9.:_-]+(\{[0-9,]+\})?(\/[0-9]{1,3})?$/,
	'app.xinetd.invalid_client',
);

const TIME = '([01][0-9]|2[0-3]):[0-5][0-9]';
export const accessTimes = pattern(
	new RegExp(`^${TIME}-${TIME}( ${TIME}-${TIME})*$`),
	'app.xinetd.invalid_times',
);

export const redirect: Validator = (v) => {
	if (v === '') return null;
	const m = /^(?:\[([^\]]+)\]|([^:]+)):([0-9]+)$/.exec(v);
	const host = m && (m[1] ? validators.ipv6(m[1]) : validators.hostname(m[2]!)) === null;
	return host && validators.port(m[3]!) === null ? null : 'app.xinetd.invalid_redirect';
};

export const address = (host: string, port: string) =>
	host ? `${host.includes(':') ? `[${host}]` : host}:${port}` : port;
