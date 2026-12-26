// SPDX-License-Identifier: Apache-2.0
// smartdns.conf is a list of space separated words, so no value written by
// the init script may contain white space.
import { validators, type Validator } from '@nuci/ui';

const pattern =
	(re: RegExp, error: string): Validator =>
	(v) =>
		v === '' || re.test(v) ? null : `app.smartdns.err.${error}`;
const each =
	(re: RegExp, error: string): Validator =>
	(v) =>
		v === '' || v.split(',').every((part) => re.test(part))
			? null
			: `app.smartdns.err.${error}`;

/** `none`, or a list of `ping`, `tcp:<port>` and `tcp-syn:<port>`. */
export const speedCheck: Validator = (v) => {
	if (v === '' || v === 'none') return null;
	const ok = v.split(',').every((part) => {
		const m = /^(?:ping|tcp(?:-syn)?:([0-9]+))$/.exec(part);
		return m && (m[1] === undefined || validators.port(m[1]) === null);
	});
	return ok ? null : 'app.smartdns.err.speedCheck';
};
export const ipset = each(/^(#[46]:)?[A-Za-z0-9_-]+$/, 'ipset');
export const nftset = each(/^#[46]:(-|(ip|ip6|inet)#[A-Za-z0-9_-]+#[A-Za-z0-9_-]+)$/, 'nftset');
export const proxyUrl = pattern(/^(socks5|http):\/\/\S+$/, 'proxy');
export const downloadUrl = pattern(/^(https?|ftp):\/\/\S+$/, 'url');
export const word = pattern(/^[A-Za-z0-9._-]{1,64}$/, 'word');
export const devices = pattern(/^[A-Za-z0-9._-]+([ ,]+[A-Za-z0-9._-]+)*$/, 'devices');
/** smartdns does not start when a pin is no SHA-256 digest. */
export const spkiPin = pattern(/^[A-Za-z0-9+/]{43}=$/, 'spki');
export const size = pattern(/^[0-9]{1,9}[KMG]?$/i, 'size');
/** The init script creates missing list files with an unquoted `touch`. */
export const path = pattern(/^(?!.*\/\.\.(\/|$))(\/[A-Za-z0-9._+-]+)+$/, 'path');
/** A download is stored under this name; it must stay in its directory. */
export const fileName = pattern(/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/, 'fileName');

/** An upstream's address: DNS over HTTPS wants a URL, the others a host. */
export function upstream(type: string): Validator {
	if (type === 'https' || type === 'h3')
		return pattern(/^((https|h3):\/\/\S+|[^\s:/]+(\/\S*)?)$/, 'upstreamUrl');
	return (v) =>
		v === '' ||
		validators.ipaddr(v) === null ||
		validators.hostname(v) === null ||
		/^(udp|tcp|tls|quic):\/\/\S+$/.test(v)
			? null
			: 'app.smartdns.err.upstream';
}
