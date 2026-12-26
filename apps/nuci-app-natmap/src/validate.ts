// SPDX-License-Identifier: Apache-2.0
//
// Field checks for uci natmap; each returns null or a message key. The
// native init validates again and skips a rule that fails.
import { validators, type Validator } from '@nuci/ui';

const { hostname, integer, ipaddr, ipv6, port, portRange } = validators;

/** IPv4/IPv6 address or DNS name. */
export const host: Validator = (v) =>
	v === '' || !ipaddr(v) || !hostname(v) ? null : 'natmap.err_host';

/** `host`, `host:port`, `[ipv6]:port` or a bare IPv6 address. */
export const server: Validator = (v) => {
	if (v === '' || !ipv6(v)) return null;
	const m = /^(?:\[([^\]]+)\]|([^:[\]]+))(?::([0-9]+))?$/.exec(v);
	const ok = m && (m[1] ? !ipv6(m[1]) : !host(m[2]!)) && !port(m[3] ?? '');
	return ok ? null : 'natmap.err_server';
};

/** 0 (any), one port, or an ascending range "10000-10020". */
export const bindPort: Validator = (v) =>
	v === '0' || (!v.includes(':') && !portRange(v)) ? null : 'validate.port_range';

/** 0 keeps the public port. */
export const targetPort: Validator = integer(0, 65535);

/** natmap takes hex (0x1), octal (01) and decimal marks. */
export const fwmark: Validator = (v) =>
	v === '' ||
	(/^(0[xX][0-9A-Fa-f]{1,8}|0[0-7]{1,11}|[1-9][0-9]{0,9}|0)$/.test(v) &&
		(/^0[0-7]/.test(v) ? parseInt(v, 8) : Number(v)) <= 0xffffffff)
		? null
		: 'natmap.err_fwmark';

/** Absolute path, kept to characters that need no quoting in the init script. */
export const script: Validator = (v) =>
	v === '' || (/^(\/[A-Za-z0-9_.+-]+)+$/.test(v) && v.length < 256 && !/\/\.\.?(\/|$)/.test(v))
		? null
		: 'natmap.err_path';

export const congestion: Validator = (v) =>
	/^[A-Za-z0-9_-]{0,32}$/.test(v) ? null : 'natmap.err_congestion';
