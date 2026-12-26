// SPDX-License-Identifier: Apache-2.0
// Validators for OpenVPN options. They return an i18n key (or null) like
// the ones in @nuci/ui; the values end up unquoted in a generated config
// file, so no spaces where one word is expected and no quotes or backslashes.

type Validator = (v: string) => string | null;

const ipv4 = (v: string) =>
	v.split('.').length === 4 &&
	v.split('.').every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255);

const WORD = String.raw`[^\s"'\\]+`;
const PATH = new RegExp(String.raw`^/${WORD}$`);
const TLS_AUTH = new RegExp(String.raw`^/${WORD}( [01])?$`);
const HOST = /^[A-Za-z0-9._:[\]-]+$/;
const PROTO = /^(udp|tcp)[46]?(-client)?$/;
const ROUTE_GW = /^(vpn_gateway|net_gateway|remote_host|[0-9.]+)$/;
const IDENT = /^[A-Za-z0-9_.:-]+$/;
const USER = /^[a-z_][a-z0-9_-]{0,31}$/;

export const absPath: Validator = (v) => (v === '' || PATH.test(v) ? null : 'openvpn.path_invalid');

export const tlsAuth: Validator = (v) =>
	v === '' || TLS_AUTH.test(v) ? null : 'openvpn.tls_auth_invalid';

/** "host [port [proto]]" as in OpenVPN's remote directive. */
export const remote: Validator = (v) => {
	const m = /^(\S+)(?: (\d{1,5}))?(?: (\S+))?$/.exec(v.trim());
	if (!m || !HOST.test(m[1]!)) return 'openvpn.remote_invalid';
	if (m[2] !== undefined && (Number(m[2]) < 1 || Number(m[2]) > 65535))
		return 'openvpn.remote_invalid';
	if (m[3] !== undefined && !PROTO.test(m[3])) return 'openvpn.remote_invalid';
	return null;
};

/** "10.8.0.0 255.255.255.0" */
export const netMask: Validator = (v) => {
	if (v === '') return null;
	const p = v.split(' ');
	return p.length === 2 && p.every((x) => ipv4(x)) ? null : 'openvpn.netmask_invalid';
};

/** "network netmask [gateway [metric]]" */
export const route: Validator = (v) => {
	const p = v.trim().split(/\s+/);
	if (p.length < 2 || p.length > 4) return 'openvpn.route_invalid';
	if (!p.slice(0, 2).every(ipv4)) return 'openvpn.route_invalid';
	if (p[2] !== undefined && !ROUTE_GW.test(p[2])) return 'openvpn.route_invalid';
	if (p[3] !== undefined && !/^\d{1,5}$/.test(p[3])) return 'openvpn.route_invalid';
	return null;
};

/** "interval timeout" */
export const keepalive: Validator = (v) =>
	v === '' || /^\d{1,5} \d{1,5}$/.test(v) ? null : 'openvpn.keepalive_invalid';

/** A directive sent to clients: "route 192.168.1.0 255.255.255.0", "dhcp-option DNS 10.8.0.1". */
export const pushOption: Validator = (v) =>
	/^[A-Za-z][A-Za-z0-9-]*( [^"\\\r\n]+)?$/.test(v.trim()) ? null : 'openvpn.push_invalid';

export const identifier: Validator = (v) =>
	v === '' || IDENT.test(v) ? null : 'openvpn.ident_invalid';

export const unixName: Validator = (v) =>
	v === '' || USER.test(v) ? null : 'openvpn.user_invalid';

/** A network device name such as tun, tun0, tap1. */
export const device: Validator = (v) =>
	v === '' || /^[A-Za-z][A-Za-z0-9_.-]{0,14}$/.test(v) ? null : 'openvpn.dev_invalid';

/** "address port" of an HTTP proxy, optionally with a login file and method. */
export const httpProxy: Validator = (v) => {
	const m = /^([^\s"'\\]+) (\d{1,5})( [^"'\\\r\n]+)?$/.exec(v);
	return v === '' || (m && HOST.test(m[1]!) && Number(m[2]) >= 1 && Number(m[2]) <= 65535)
		? null
		: 'openvpn.proxy_invalid';
};

/** Written as one line of a file. */
export const plainText: Validator = (v) =>
	/[\r\n]/.test(v) || v.length > 256 ? 'openvpn.text_invalid' : null;

/** The name of an instance is part of file names and of the log. */
export const instanceName: Validator = (v) =>
	/^[A-Za-z0-9_]{1,32}$/.test(v) ? null : 'openvpn.name_invalid';

/** File names the router accepts in /etc/openvpn (it checks again). */
export const fileName: Validator = (v) =>
	/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(ovpn|conf|crt|cer|pem|key|crl|dh|auth|pass)$/.test(v) &&
	!v.includes('..')
		? null
		: 'openvpn.file_name_invalid';

export const keyFileName: Validator = (v) =>
	/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}\.key$/.test(v) && !v.includes('..')
		? null
		: 'openvpn.key_name_invalid';

/** At most 48 KiB, text only. */
export const fileContent: Validator = (v) =>
	v.trim() === ''
		? 'validate.required'
		: v.includes('\0')
			? 'openvpn.file_binary'
			: new TextEncoder().encode(v).length > 48 * 1024
				? 'openvpn.file_too_big'
				: null;
