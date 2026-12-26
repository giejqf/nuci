// SPDX-License-Identifier: Apache-2.0
'use strict';

import { test, eq, ok, done } from 'harness';
import { mkdir, readfile, rmdir, unlink } from 'fs';
import { uci_stub } from 'stubs';
import { parse_dump, status, genkey, genpsk, sync, valid_key } from 'nuci.app.wireguard';

const PRIV = 'cGVyc29uYWwga2V5IGZvciB0ZXN0aW5nIG9ubHkhIUE=';
const PUB = 'aGVsbG8gd29ybGQgdGhpcyBpcyBhIHB1YmxpYyBrZXk=';
const DUMP = `wg0\t${PRIV}\t${PUB}\t51820\toff\n` +
	`wg0\t${PUB}\t(none)\t192.0.2.7:51821\t10.9.0.2/32,fd00:9::2/128\t1791790000\t1024\t2048\t25\n` +
	`wg0\t${PRIV}\tc2VjcmV0IHByZXNoYXJlZCBrZXkgZm9yIHRlc3RpbmdBRT=\t(none)\t(none)\t0\t0\t0\toff\n`;

test('dump parsing never returns private or preshared keys', () => {
	let s = parse_dump(DUMP);
	eq(s.wg0.public_key, PUB);
	eq(s.wg0.listen_port, 51820);
	eq(s.wg0.peers[0], {
		public_key: PUB, preshared_key: false, endpoint: '192.0.2.7:51821',
		allowed_ips: [ '10.9.0.2/32', 'fd00:9::2/128' ], latest_handshake: 1791790000,
		rx_bytes: 1024, tx_bytes: 2048, persistent_keepalive: 25,
	});
	eq(s.wg0.peers[1].preshared_key, true);
	eq(s.wg0.peers[1].endpoint, null);
	ok(index(sprintf('%J', s), 'c2VjcmV0') < 0, 'no psk in output');
});

test('status runs wg show all dump', () => {
	let ran = [];
	status({ run: (argv) => (push(ran, argv), DUMP) });
	eq(ran, [ [ 'wg', 'show', 'all', 'dump' ] ]);
});

test('keys: genkey passes no key as an argument; anything but keys is refused', () => {
	let ran = [];
	let run = (argv) => (push(ran, argv), `${PRIV}\n${PUB}\n`);
	eq(genkey({ run }), { private_key: PRIV, public_key: PUB });
	eq(length(ran), 1);
	ok(index(sprintf('%J', ran), PRIV) < 0, 'no key in the command');
	eq(genkey({ run: () => 'garbage' }), 8);
	eq(genkey({ run: () => `${PRIV}\n` }), 8);
	eq(genpsk({ run: () => `${PRIV}\n` }), { preshared_key: PRIV });
	eq(genpsk({ run: () => null }), 8);
	eq(valid_key(`${PRIV}\nPostUp = reboot`), false);
});

test('sync renews only running tunnels whose peers changed', () => {
	let root = trim(readfile('/proc/sys/kernel/random/uuid'));
	root = `/tmp/nuci-wg-test-${root}`;
	for (let d in [ '', '/var', '/var/run' ]) mkdir(root + d, 0700);
	let peer = { '.type': 'wireguard_wg0', public_key: PUB, allowed_ips: [ '10.9.0.2' ] };
	let data = { network: {
		wg0: { '.type': 'interface', proto: 'wireguard' },
		down: { '.type': 'interface', proto: 'wireguard' },
		p1: peer,
		p2: { '.type': 'wireguard_down', public_key: PUB },
	} };
	let psk = '(none)', renewed = [];
	let run = (argv) => {
		if (argv[0] == 'ubus') return push(renewed, argv), '';
		if (argv[2] == 'interfaces') return 'wg0\n';
		return argv[2] == 'wg0' ? `${PUB}\t${psk}\n` : null;
	};
	let go = () => sync({ root, run, uci: uci_stub(data) });
	eq(go(), [], 'first run only records');
	eq(go(), [], 'unchanged');
	peer.endpoint_host = '192.0.2.9';
	eq(go(), [ 'wg0' ], 'a new endpoint is applied');
	eq(renewed, [ [ 'ubus', 'call', 'network.interface.wg0', 'renew' ] ]);
	eq(go(), [], 'once');
	peer.preshared_key = PRIV;
	eq(go(), [ 'wg0' ], 'a new preshared key is applied');
	psk = PRIV;
	eq(go(), []);
	ok(index(readfile(`${root}/var/run/nuci/wireguard-wg0`), PRIV) < 0, 'no secret in the state file');
	peer.disabled = '1';
	eq(go(), [ 'wg0' ], 'a disabled peer is dropped');
	unlink(`${root}/var/run/nuci/wireguard-wg0`);
	for (let d in [ '/var/run/nuci', '/var/run', '/var', '' ]) rmdir(root + d);
});

done();
