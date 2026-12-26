// SPDX-License-Identifier: Apache-2.0
//
// The checks of /etc/init.d/weechat: it refuses to start on any of these, so
// the page says so before anything is saved.

import { validators, type Validator } from '@nuci/ui';

export const DEFAULT_CERT = '/etc/weechat/tls/relay.pem';
export const LOG_DIR = '/var/log/weechat';

export interface Listener {
	port: string;
	tls: boolean;
}

/** WeeChat takes one listener with TLS and one without, on different ports. */
export function listenerProblem(all: Listener[]): string | null {
	if (new Set(all.map((l) => Number(l.port))).size < all.length)
		return 'app.weechat.err.port_used';
	return all.length > 2 || (all.length === 2 && all[0]!.tls === all[1]!.tls)
		? 'app.weechat.err.listeners'
		: null;
}

/** WeeChat evaluates `${...}` in its options. */
export const plain: Validator = (v) => (v.includes('${') ? 'app.weechat.err.expression' : null);

export const nicks: Validator = (v) =>
	plain(v) ?? (v === '' || /^[^\s,]+(,[^\s,]+)*$/.test(v) ? null : 'app.weechat.err.nicks');

/** The section name is the server's name in WeeChat. */
export const serverName: Validator = (v) =>
	/^cfg[0-9a-f]{6}$/.test(v) ? 'app.weechat.err.server_name' : null;

export const serverAddress: Validator = (v) =>
	v === '' ? 'validate.required' : /^[A-Za-z0-9._:-]+$/.test(v) ? null : 'validate.hostname';

/** Authentication needs a password; NickServ replaces some words in it. */
export const password =
	(method: string): Validator =>
	(v) => {
		if (method === 'none' || method === '') return null;
		if (v.trim() === '') return 'validate.required';
		return method === 'nickserv' && /\$(nick|channel|server)/.test(v)
			? 'app.weechat.err.nickserv'
			: null;
	};

export const relayAddress: Validator = (v) => (v === '' ? null : validators.ipaddr(v));

/** An absolute path without "." or ".." parts; "%" is special in log paths. */
export const path =
	(log = false): Validator =>
	(v) =>
		v === '' ||
		(/^\/[^\n]*$/.test(v) &&
			!/\/\.\.?(\/|$)/.test(v) &&
			!v.includes('${') &&
			!(log && v.includes('%')))
			? null
			: 'app.weechat.err.path';

/** Names for the certificate: host names and addresses, separated by commas. */
export const certNames: Validator = (v) =>
	v
		.split(',')
		.map((n) => n.trim())
		.every((n) => n === '' || !validators.hostname(n) || !validators.ipaddr(n))
		? null
		: 'app.weechat.err.names';

export const certName: Validator = (v) =>
	/^[A-Za-z0-9.:_-]{1,64}$/.test(v) ? null : 'app.weechat.err.name';
