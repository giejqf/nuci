// SPDX-License-Identifier: Apache-2.0
// Privoxy starts with most mistakes in its configuration and only logs them,
// so the fields check the syntax its manual describes.
import { validators, type Validator } from '@nuci/ui';

const { hostname, integer, ipv4, ipv6, port } = validators;

const check =
	(ok: (v: string) => boolean, error: string): Validator =>
	(v) =>
		v === '' || ok(v) ? null : `privoxy.err.${error}`;

/** "host", "192.0.2.1" or "[2001:db8::1]"; Privoxy wants IPv6 in brackets. */
function isHost(v: string): boolean {
	const v6 = /^\[(.+)\]$/.exec(v);
	if (v6) return ipv6(v6[1]!) === null;
	return v !== '' && (/^[0-9.]+$/.test(v) ? ipv4(v) : hostname(v)) === null;
}

/** Splits a trailing ":port" off; null when the port is not valid. */
function withPort(v: string): { host: string; port: string } | null {
	const m = /^(.*?)(?::([0-9]+))?$/.exec(v)!;
	return m[2] !== undefined && port(m[2]) !== null ? null : { host: m[1]!, port: m[2] ?? '' };
}

export const listen = check((v) => {
	const at = withPort(v);
	return !!at?.port && isHost(at.host);
}, 'listen');

/** One or two networks: who may connect, and optionally where to. */
export const access = check((v) => {
	const networks = v.split(' ');
	return (
		networks.length <= 2 &&
		networks.every((network) => {
			const [address = '', prefix, extra] = network.split('/');
			const at = withPort(address);
			if (!at || extra !== undefined || !isHost(at.host)) return false;
			const max = at.host.startsWith('[') ? 128 : 32;
			return prefix === undefined || (prefix !== '' && integer(0, max)(prefix) === null);
		})
	);
}, 'access');

const proxy = (v: string, login: boolean) => {
	const at = withPort(login ? v.replace(/^[^\s@]+@/, '') : v);
	return !!at && isHost(at.host);
};

/** "pattern proxy:port", with "." for no proxy. */
export const forward = check((v) => {
	const [pattern, parent = '', extra] = v.split(' ');
	return !!pattern && extra === undefined && (parent === '.' || proxy(parent, true));
}, 'forward');

/** "pattern socks:port http:port", with "." for no HTTP proxy behind it. */
export const forwardSocks = check((v) => {
	const [pattern, socks = '', parent = '', extra] = v.split(' ');
	return (
		!!pattern &&
		extra === undefined &&
		proxy(socks, true) &&
		(parent === '.' || proxy(parent, false))
	);
}, 'forward_socks');

export const fileName = check((v) => /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/.test(v), 'file');

const parts = (v: string) => v.split('/').slice(1);
const isPath = (v: string) =>
	v.startsWith('/') && parts(v).every((p) => /^[A-Za-z0-9_+-][A-Za-z0-9._+-]*$/.test(p));

/**
 * The init script changes the mode and group of everything in this directory:
 * a shared one such as /etc must not be used.
 */
export const configDir = check(
	(v) =>
		isPath(v) &&
		(/^\/etc\/privoxy(\/|$)/.test(v) ||
			(parts(v).length > 1 && !/^\/(etc|usr|lib|www|root|overlay|rom)\//.test(v))),
	'config_dir',
);
/** Also the only places the log is shown from. */
export const logDir = check((v) => isPath(v) && /^\/(var\/log|tmp|mnt)(\/|$)/.test(v), 'log_dir');

export const email = check((v) => /^[^\s@\\]+@[^\s@\\]+$/.test(v), 'email');
export const url = check((v) => /^https?:\/\/[^\s\\]+$/.test(v), 'url');
/** A web address, or a directory with the manual on the router. */
export const manual = check((v) => url(v) === null || isPath(v), 'manual');
export const headers = check((v) => /^[A-Za-z0-9-]+( [A-Za-z0-9-]+)*$/.test(v), 'headers');
