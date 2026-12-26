// SPDX-License-Identifier: Apache-2.0
//
// Rules of the tor and tor-hs configuration. Tor refuses its whole
// configuration, and does not start, over one bad value.

import { validators, type Validator } from '@nuci/ui';

export const CUSTOM_FILE = '/etc/tor/torrc_custom';
/** What /ubus carries and the router accepts. */
export const MAX_CUSTOM = 32768;

/** Also the name of the directory with the keys of the service. */
export const serviceName =
	(taken: string[]): Validator =>
	(v) =>
		!/^[A-Za-z0-9_-]{1,64}$/.test(v)
			? 'app.tor.bad_name'
			: taken.includes(v)
				? 'app.tor.name_taken'
				: null;

/** A port, or "port of the service;port of the onion address". */
export const portMapping: Validator = (v) => {
	const ports = v.split(';');
	return ports.length <= 2 && ports.every((p) => /^\d+$/.test(p) && validators.port(p) === null)
		? null
		: 'app.tor.bad_ports';
};

/** Tor looks names up when it starts and gives up if one is unknown. */
export const target: Validator = (v) => (v === 'localhost' ? null : validators.ipv4(v));

export const path: Validator = (v) =>
	v === '' || (/^\/[^\s'"\\]*$/.test(v) && !v.split('/').includes('..'))
		? null
		: 'app.tor.bad_path';

export const customText: Validator = (v) =>
	new TextEncoder().encode(v).length > MAX_CUSTOM ? 'app.tor.too_long' : null;

/** "22 → 127.0.0.1:2222" for each port of an onion service. */
export function describePorts(ports: string[], address: string): string {
	return ports
		.map((p) => {
			const [local, onion = local] = p.split(';');
			return `${onion} → ${address || '127.0.0.1'}:${local}`;
		})
		.join(', ');
}
