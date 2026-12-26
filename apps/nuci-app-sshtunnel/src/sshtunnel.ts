// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

/** Tunnel section types of /etc/config/sshtunnel. */
export const TUNNEL_TYPES = ['tunnelL', 'tunnelR', 'tunnelD', 'tunnelW'] as const;

/**
 * A host name or IPv4 address. IPv6 is refused: ssh gets `address:port`, and
 * the init script does not put brackets around the address.
 */
export const hostOrIpv4: Validator = (v) =>
	v === '' || validators.hostname(v) === null ? null : 'app.sshtunnel.err_host';

/** Same, or `*` to listen on every address. */
export const listenAddress: Validator = (v) =>
	v === '*' || hostOrIpv4(v) === null ? null : 'app.sshtunnel.err_listen';

/** The init script splits its arguments at spaces. */
export const oneWord: Validator = (v) => (/\s/.test(v) ? 'app.sshtunnel.err_spaces' : null);

/** Tunnel device: a unit number or `any`. */
export const tunnelDevice: Validator = (v) =>
	v === '' || v === 'any' || /^\d{1,5}$/.test(v) ? null : 'app.sshtunnel.err_device';

export const keyName: Validator = (v) =>
	v === '' || (/^[A-Za-z][A-Za-z0-9._-]{0,47}$/.test(v) && !v.includes('..'))
		? null
		: 'app.sshtunnel.err_key_name';

/** What a one-line public key is, e.g. `ssh-ed25519`. */
export const keyType = (key: string): string => key.split(' ')[0] || '—';
