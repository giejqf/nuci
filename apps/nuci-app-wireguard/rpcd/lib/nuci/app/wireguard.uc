// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-wireguard: runtime status from `wg show all dump` (private keys
// never leave the router through it; preshared keys become a flag) and key
// generation with wireguard-tools.

'use strict';

import { mkdir, readfile, writefile } from 'fs';
import { STATUS } from 'nuci.rpc';
import { context } from 'nuci.util';

const KEY_RE = /^[A-Za-z0-9+\/]{42}[AEIMQUYcgkosw480]=$/s;

function num(s) {
	let n = +s;
	return n == n ? n : 0;
}

/** Parse `wg show all dump` (tab separated; interface line has 5 fields, peers 9). */
function parse_dump(text) {
	let out = {};
	for (let line in split(text ?? '', '\n')) {
		let f = split(line, '\t');
		if (length(f) == 5) {
			out[f[0]] = {
				public_key: f[2],
				listen_port: num(f[3]),
				fwmark: f[4] == 'off' ? null : f[4],
				peers: [],
			};
		}
		else if (length(f) == 9 && out[f[0]]) {
			push(out[f[0]].peers, {
				public_key: f[1],
				preshared_key: f[2] != '(none)',
				endpoint: f[3] == '(none)' ? null : f[3],
				allowed_ips: f[4] == '(none)' ? [] : split(f[4], ','),
				latest_handshake: num(f[5]),
				rx_bytes: num(f[6]),
				tx_bytes: num(f[7]),
				persistent_keepalive: f[8] == 'off' ? 0 : num(f[8]),
			});
		}
	}
	return out;
}

function status(ctx) {
	let c = context(ctx);
	return { interfaces: parse_dump(c.run([ 'wg', 'show', 'all', 'dump' ])) };
}

function valid_key(k) {
	return type(k) == 'string' && match(k, KEY_RE) != null;
}

// One shell, so that the private key never is an argument of a process.
const GENKEY = 'k=$(wg genkey) && printf "%s\\n" "$k" && printf "%s" "$k" | wg pubkey';

function genkey(ctx) {
	let c = context(ctx);
	let keys = split(trim(c.run([ 'sh', '-c', GENKEY ]) ?? ''), '\n');
	return length(keys) == 2 && valid_key(keys[0]) && valid_key(keys[1])
		? { private_key: keys[0], public_key: keys[1] }
		: STATUS.NOT_SUPPORTED;
}

function genpsk(ctx) {
	let c = context(ctx);
	let psk = trim(c.run([ 'wg', 'genpsk' ]) ?? '');
	return valid_key(psk) ? { preshared_key: psk } : STATUS.NOT_SUPPORTED;
}

const NAME_RE = /^[A-Za-z0-9_]{1,15}$/s;
const STATE = '/var/run/nuci';

function text(v) {
	return type(v) == 'array' ? join(' ', v) : (v ?? '');
}

/** What the config asks for: comparable lines (no secrets) and preshared keys. */
function configured(uci, name) {
	let lines = [], psk = {};
	uci.foreach('network', `wireguard_${name}`, (p) => {
		if (p.disabled == '1' || type(p.public_key) != 'string') return;
		psk[p.public_key] = p.preshared_key ?? '(none)';
		push(lines, join('\t', map([ 'public_key', 'allowed_ips', 'route_allowed_ips',
			'endpoint_host', 'endpoint_port', 'persistent_keepalive' ], (k) => text(p[k]))));
	});
	return { lines: join('\n', sort(lines)), psk };
}

/** Public key -> preshared key of the running peers; null when the tunnel is down. */
function running(c, name) {
	let out = c.run([ 'wg', 'show', name, 'preshared-keys' ]);
	if (out == null || !length(filter(c.interfaces, (i) => i == name))) return null;
	let psk = {};
	for (let line in split(out, '\n')) {
		let f = split(line, '\t');
		if (length(f) == 2) psk[f[0]] = f[1];
	}
	return psk;
}

function same(a, b) {
	if (length(a) != length(b)) return false;
	for (let k, v in a)
		if (b[k] != v) return false;
	return true;
}

/**
 * netifd applies peers only when a tunnel is set up, so a config reload leaves
 * changed peers behind. Let it set up again the tunnels whose peers differ from
 * what was applied last ("renew" keeps the tunnel up). Tunnels that are down
 * stay down. Returns the names renewed.
 */
function sync(ctx) {
	let c = context(ctx), done = [];
	c.interfaces = split(trim(c.run([ 'wg', 'show', 'interfaces' ]) ?? ''), /[ \n]+/s);
	mkdir(c.root + STATE, 0700);
	c.uci.foreach('network', 'interface', (s) => {
		let name = s['.name'];
		if (s.proto != 'wireguard' || !match(name, NAME_RE)) return;
		let now = running(c, name);
		if (!now) return;
		let want = configured(c.uci, name), file = `${c.root}${STATE}/wireguard-${name}`;
		let last = readfile(file);
		if ((last != null && last != want.lines) || !same(want.psk, now)) {
			c.run([ 'ubus', 'call', `network.interface.${name}`, 'renew' ]);
			push(done, name);
		}
		if (last != want.lines) writefile(file, want.lines);
	});
	return done;
}

export { parse_dump, status, genkey, genpsk, valid_key, sync };
