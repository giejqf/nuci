// SPDX-License-Identifier: Apache-2.0
//
// The native init scripts write these values into NUT's own files without
// quoting. Each check refuses what NUT would then read differently.
import { validators, type Validator } from '@nuci/ui';

const { hostname, integer, ipaddr } = validators;

const matches =
	(pattern: RegExp, key: string): Validator =>
	(v) =>
		v === '' || pattern.test(v) ? null : key;

/** UPS names are section names and appear in NUT addresses (name@host). */
export const upsName: Validator = (v) =>
	/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v) && !['upsd', 'driver_global'].includes(v)
		? null
		: 'nut.err_ups_name';

/** A UPS on any NUT server may have a freer name. */
export const upsRef = matches(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, 'nut.err_ups_ref');

/** One word: a space, "#", "=", quotes or backslashes end or change the value. */
export const plainWord = matches(/^(?!.*["\\#=])[!-~]{1,128}$/, 'nut.err_word');

/** Text in double quotes; NUT drops everything that is not ASCII. */
export const text: Validator = (v) =>
	v.length <= 128 && /^[ -~]*$/.test(v) && !/["\\#]/.test(v) ? null : 'nut.err_text';

export const host: Validator = (v) =>
	v === '' || !ipaddr(v) || !hostname(v) ? null : 'nut.err_host';

/** upsmon and the status pages take IPv6 addresses only in brackets. */
export const remoteHost: Validator = (v) =>
	/^\[.*\]$/.test(v) ? host(v.slice(1, -1)) : v.includes(':') ? 'nut.err_host_ipv6' : host(v);

export const path: Validator = (v) =>
	v === '' ||
	(v.length < 256 &&
		/^(\/[A-Za-z0-9_.+-]+)+$/.test(v) &&
		!v.split('/').some((part) => part === '.' || part === '..'))
		? null
		: 'nut.err_path';

export const usbId = matches(/^[0-9A-Fa-f]{4}$/, 'nut.err_usb_id');

export const seconds = integer(0, 86400);

/** IGNORE switches notifications off, so it stands alone. */
export const notifyFlags = (flags: string[]) =>
	flags.includes('IGNORE') && flags.length > 1 ? 'nut.err_ignore' : null;

/** NUT cuts an unquoted value at the first space. */
export const quote = (v: string) => (/\s/.test(v) ? `"${v}"` : v);
export const unquote = (v: string) => /^"(.*)"$/.exec(v)?.[1] ?? v;

/** Which groups of driver settings apply. */
export function driverKind(driver: string): { usb: boolean; snmp: boolean } {
	return { usb: /usb|qx/.test(driver), snmp: driver.startsWith('snmp') };
}
