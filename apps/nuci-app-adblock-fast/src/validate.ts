// SPDX-License-Identifier: Apache-2.0

/** What adblock-fast 1.2.4 can write, the default first. */
export const BACKENDS = [
	'dnsmasq.servers',
	'dnsmasq.addnhosts',
	'dnsmasq.conf',
	'dnsmasq.ipset',
	'dnsmasq.nftset',
	'smartdns.domainset',
	'smartdns.ipset',
	'smartdns.nftset',
	'unbound.adb_list',
];

export function feedUrl(value: string): string | null {
	if (!value) return null;
	if (/[\s\p{Cc}]/u.test(value)) return 'adblock-fast.invalid_url';
	try {
		const u = new URL(value);
		return ['https:', 'http:'].includes(u.protocol) &&
			!!u.hostname &&
			!u.username &&
			!u.password
			? null
			: 'adblock-fast.invalid_url';
	} catch {
		return 'adblock-fast.invalid_url';
	}
}

/** `*`, `-`, an index or the name of a section of the resolver's configuration. */
export const instance = (value: string) =>
	/^(\*|-|[A-Za-z0-9_]+)$/.test(value) ? null : 'adblock-fast.invalid_instance';

export const interfaceName = (value: string) =>
	/^[A-Za-z0-9_.-]{1,32}$/.test(value) ? null : 'adblock-fast.invalid_interface';

/** adblock-fast silently uses /etc instead of a directory it does not accept. */
export const cacheDir = (value: string) =>
	value === '' || (/^(\/[A-Za-z0-9_.-]+)+$/.test(value) && !/\/\.\.?(\/|$)/.test(value))
		? null
		: 'adblock-fast.invalid_dir';
