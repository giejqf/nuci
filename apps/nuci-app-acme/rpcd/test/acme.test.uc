// SPDX-License-Identifier: Apache-2.0
'use strict';

import { readfile } from 'fs';
import { test, eq, ok, here, done } from 'harness';
import { uci_stub, ubus_stub } from 'stubs';
import { parse_provider, parse_log, providers, status, renew, abort, schedule } from 'nuci.app.acme';
import { RUNNER } from 'nuci.job';

const fixtures = here() + '/../../apps/nuci-app-acme/rpcd/test/fixtures';
// Recorded on the 25.12.0 armsr lab (acme-acmesh 3.1.3): a standalone issuance that failed
// because uhttpd already listens on port 80. The certificate is made by openssl with a test CA
// named like Let's Encrypt's staging CA.
const SERVICE = json(readfile(fixtures + '/service-list.json'));
const LOG = readfile(fixtures + '/logread.txt');
const NOW = 1793068689 + 86400;

function ctx(root, certs, global, ran, spawned) {
	let data = { acme: { cfg: { '.type': 'acme', ...(global ?? { account_email: 'admin@router.example' }) } } };

	for (let n, c in certs ?? {})
		data.acme[n] = { '.type': 'cert', ...c };

	return {
		root: fixtures + '/' + root,
		now: NOW,
		ubus: ubus_stub({ 'service.list': (root == 'root') ? SERVICE : {} }),
		uci: uci_stub(data),
		run: (argv) => { push(ran ?? [], argv); return LOG; },
		spawn: (argv) => { push(spawned ?? [], argv); return 0; },
	};
}

test('parse_provider: name, site and both option groups, optional flag', () => {
	let cf = parse_provider('dns_cf', readfile(fixtures + '/root/usr/lib/acme/client/dnsapi/dns_cf.sh'));

	eq([ cf.id, cf.name, cf.site ], [ 'dns_cf', 'CloudFlare', 'CloudFlare.com' ]);
	eq(map(cf.options, o => o.name), [ 'CF_Key', 'CF_Email' ]);
	eq(map(cf.alt, o => [ o.name, o.optional ]), [ [ 'CF_Token', false ], [ 'CF_Account_ID', false ], [ 'CF_Zone_ID', true ] ]);
	eq(parse_provider('dns_cf', 'nothing here'), null);
	// A description line above "Options:" is not an option.
	eq(map(parse_provider('dns_acmedns', readfile(fixtures + '/root/usr/lib/acme/client/dnsapi/dns_acmedns.sh')).options, o => o.name),
		[ 'ACMEDNS_USERNAME', 'ACMEDNS_PASSWORD', 'ACMEDNS_SUBDOMAIN', 'ACMEDNS_BASE_URL' ]);
});

test('parse_provider: the JSON style of newer scripts', () => {
	let p = parse_provider('dns_czechia', readfile(fixtures + '/root/usr/lib/acme/client/dnsapi/dns_czechia.sh'));

	eq([ p.id, p.name, length(p.alt) ], [ 'dns_czechia', 'czechia', 0 ]);
	eq(map(p.options, o => [ o.name, o.optional ]), [ [ 'CZ_AuthorizationToken', false ], [ 'CZ_Zones', false ], [ 'CZ_API_BASE', true ] ]);
	eq(parse_provider('dns_x', "dns_x_info='[ not json'"), { id: 'dns_x', name: 'x', site: null, options: [], alt: [] });
});

test('providers: only dns_*.sh files, sorted by name; not installed without the directory', () => {
	let p = providers(ctx('root'));

	eq(p.installed, true);
	eq(map(p.providers, x => x.id), [ 'dns_acmedns', 'dns_aws', 'dns_cf', 'dns_czechia', 'dns_duckdns', 'dns_freedns' ]);
	eq(providers(ctx('empty')), { installed: false, providers: [] });
});

test('parse_log: keeps the package\'s own tags, drops unrelated daemons', () => {
	let l = parse_log(LOG + 'Tue Oct 27 02:33:02 2026 authpriv.info dropbear[6657]: Exit (root)\n');

	ok(length(l) > 5);
	eq(l[length(l) - 1], { time: 'Tue Oct 27 02:33:01 2026', level: 'err', text: 'State moved to /etc/acme/router.nuci-e2e.example_ecc.failed-1793068381' });
	eq(length(filter(l, x => match(x.text, /Exit \(root\)/s))), 0);
	// ... nor is a certificate echoed in PEM form
	eq(parse_log('Tue Oct 27 03:06:44 2026 daemon.info hook[12738]: -----BEGIN CERTIFICATE-----\nTue Oct 27 03:06:44 2026 daemon.info hook[12738]: MIIBszCCAVqgAwIBAgIUOAZNA7QOyfSGXhi6t6z76U0OVoIwCgYIKoZIzj0EAwIw\nTue Oct 27 03:06:44 2026 daemon.info hook[12738]: c+T8l5bXNg==\nTue Oct 27 03:06:44 2026 daemon.info hook[12738]: -----END CERTIFICATE-----\nTue Oct 27 03:06:44 2026 daemon.info hook[12738]: Cert success.\n'),
		[ { time: 'Tue Oct 27 03:06:44 2026', level: 'info', text: 'Cert success.' } ]);
	eq(parse_log('garbage\n'), []);
});

test('status: issued staging certificate, files, failed attempt, schedule', () => {
	let s = status(ctx('root', {
		t1: { enabled: '1', domains: [ 'router.example', 'www.router.example' ], staging: '1' },
		off: { enabled: '0', domains: [ 'other.example' ] },
	}));

	eq([ s.installed, s.email, s.running, s.scheduled, s.boot ], [ true, true, false, true, true ]);
	eq(length(s.certs), 2);

	let c = s.certs[0];

	eq([ c.section, c.enabled, c.running, c.issued, c.staging, c.expired ], [ 't1', true, false, true, true, false ]);
	eq([ c.not_before, c.not_after ], [ 1793068689, 1800844689 ]);
	eq([ c.subject, c.key ], [ 'CN=router.example', 'EC P-256' ]);
	eq(c.files, {
		crt: '/etc/ssl/acme/router.example.crt',
		key: '/etc/ssl/acme/router.example.key',
		fullchain: '/etc/ssl/acme/router.example.fullchain.crt',
		chain: '/etc/ssl/acme/router.example.chain.crt',
	});
	eq(c.failed, { count: 1, last: 1793068336 });

	eq([ s.certs[1].section, s.certs[1].enabled, s.certs[1].issued, s.certs[1].running ], [ 'off', false, false, false ]);
	eq(s.job.running, false);
});

test('status: a certificate no section claims is listed as unmanaged; expiry is judged against now', () => {
	let c = ctx('root', { t1: { domains: [ 'something.else' ] } });
	let s = status(c);

	eq(map(s.certs, x => [ x.section, x.domains[0], x.issued ]), [ [ 't1', 'something.else', false ], [ null, 'router.example', true ] ]);

	c.now = 1800844689 + 1;
	eq(status(c).certs[1].expired, true);
});

test('status: unsafe domains never reach a path; nothing installed is reported', () => {
	let s = status(ctx('root', { t1: { domains: [ '../../etc/passwd' ] }, t2: { domains: [ 'a/../b' ] }, t3: {}, t4: { domains: [ 'router.example\nx' ] } }));

	eq(map(s.certs, x => [ x.issued, length(x.files) ]), [ [ false, 0 ], [ false, 0 ], [ false, 0 ], [ false, 0 ], [ true, 4 ] ]);

	s = status(ctx('empty', { t1: { domains: [ 'router.example' ] } }, {}));
	eq([ s.installed, s.email, s.running, s.scheduled, s.boot, length(s.certs) ], [ false, false, false, false, false, 1 ]);
});

test('status: credentials and the job environment never appear in the reply', () => {
	let c = ctx('root', { t1: { domains: [ 'router.example' ], dns: 'dns_cf', credentials: [ 'CF_Token="SECRET-TOKEN"' ] } });

	c.ubus = ubus_stub({ 'service.list': { acme: { instances: { t1: { running: true, env: { CF_Token: 'SECRET-TOKEN' } } } } } });
	ok(index(sprintf('%J', status(c)), 'SECRET') < 0, 'secret leaked');
});

test('renew / abort / schedule: fixed command lines, nothing else', () => {
	let spawned = [];
	let c = ctx('root', {}, null, [], spawned);

	renew(c);
	abort(c);
	schedule(c, true);
	schedule(c, false);
	eq(spawned, [
		[ RUNNER, 'acme', '/etc/init.d/acme', 'renew' ],
		[ RUNNER, 'acme', '/etc/init.d/acme', 'abort' ],
		[ RUNNER, 'acme', '/bin/sh', '-c', '/etc/init.d/acme enable && /etc/init.d/acme start' ],
		[ RUNNER, 'acme', '/bin/sh', '-c', '/etc/init.d/acme stop; /etc/init.d/acme disable' ],
	]);
	eq(schedule(c, 'yes'), 2);
	eq(length(spawned), 4);
});

test('renew: needs the package and an account email', () => {
	let spawned = [];

	eq(renew(ctx('root', {}, {}, [], spawned)), 8);
	eq(renew(ctx('empty', {}, null, [], spawned)), 8);
	eq(abort(ctx('empty', {}, null, [], spawned)), 8);
	eq(schedule(ctx('empty', {}, null, [], spawned), true), 8);
	eq(length(spawned), 0);
});

done();
