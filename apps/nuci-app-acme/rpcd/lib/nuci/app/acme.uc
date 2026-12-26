// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-acme: certificates issued by acme.sh through OpenWrt's acme
// package. Reads the configured certificates (uci "acme"), the files the
// package leaves in /etc/ssl/acme, the DNS providers acme.sh knows, the
// recent log, and starts a renewal / changes the nightly schedule as
// detached jobs. Credentials of DNS providers are never read here: they
// stay in uci, and procd's service data (which carries them as the job's
// environment) is only inspected for "running".

'use strict';

import { access, lsdir, readfile } from 'fs';
import { context, lines } from 'nuci.util';
import { start, status as job_status } from 'nuci.job';
import { STATUS } from 'nuci.rpc';

const NAME = 'acme';
const INIT = '/etc/init.d/acme';
const CERT_DIR = '/etc/ssl/acme';
const DEFAULT_STATE_DIR = '/etc/acme';
const DNSAPI_DIR = '/usr/lib/acme/client/dnsapi';
const DOMAIN_RE = /^(\*\.)?[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/s;
const PATH_RE = /^\/[A-Za-z0-9._\/-]+$/s;
const PROVIDER_RE = /^dns_[a-z0-9_]+$/s;
const LOG_TAGS = { hook: true, 'acme-acmesh': true, 'acme-uacme': true, acme: true };
const LOG_LINES = 80;
const INFO_BYTES = 8192;
const SUFFIXES = { crt: '.crt', key: '.key', fullchain: '.fullchain.crt', combined: '.combined.crt', chain: '.chain.crt' };

const OIDS = {
	'2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU',
	'1.2.840.113549.1.1.1': 'RSA',
	'1.2.840.10045.2.1': 'EC',
	'1.3.101.112': 'Ed25519',
	'1.2.840.10045.3.1.7': 'P-256',
	'1.3.132.0.34': 'P-384',
	'1.3.132.0.35': 'P-521',
};

// One DER element at `off`: { tag, start (of the content), end }.
function tlv(s, off) {
	if (off + 2 > length(s))
		return null;

	let tag = ord(s, off);
	let len = ord(s, off + 1);
	let p = off + 2;

	if (len & 0x80) {
		let n = len & 0x7f;

		if (n < 1 || n > 3 || p + n > length(s))
			return null;

		len = 0;

		for (let i = 0; i < n; i++)
			len = (len << 8) | ord(s, p + i);

		p += n;
	}

	return (p + len <= length(s)) ? { tag, start: p, end: p + len } : null;
}

// The elements inside a constructed element.
function children(s, el) {
	let out = [];

	for (let off = el.start; off < el.end; ) {
		let c = tlv(s, off);

		if (!c || c.end > el.end)
			break;

		push(out, c);
		off = c.end;
	}

	return out;
}

function content(s, el) {
	return substr(s, el.start, el.end - el.start);
}

function oid(s, el) {
	let out = [];
	let v = 0;

	for (let i = el.start; i < el.end; i++) {
		let b = ord(s, i);

		v = (v << 7) | (b & 0x7f);

		if (b & 0x80)
			continue;

		if (!length(out)) {
			let first = (v < 80) ? int(v / 40) : 2;
			push(out, first, v - first * 40);
		}
		else
			push(out, v);

		v = 0;
	}

	return join('.', out);
}

function hex(s) {
	return join('', map(split(s, ''), c => sprintf('%02x', ord(c))));
}

// UTCTime (YYMMDDhhmmssZ) or GeneralizedTime (YYYYMMDDhhmmssZ) -> epoch seconds.
function time_of(s, el) {
	let t = content(s, el);
	let m = (el.tag == 0x17)
		? match(t, /^([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})Z$/s)
		: match(t, /^([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})Z$/s);

	if (!m)
		return null;

	let year = +m[1];

	if (el.tag == 0x17)
		year += (year < 50) ? 2000 : 1900;

	return timegm({ year, mon: +m[2], mday: +m[3], hour: +m[4], min: +m[5], sec: +m[6] });
}

// Name -> "CN=OpenWrt, O=…" (attributes in certificate order).
function name_of(s, el) {
	let parts = [];

	for (let set in children(s, el))
		for (let atv in children(s, set)) {
			let kv = children(s, atv);

			if (length(kv) == 2 && kv[0].tag == 0x06)
				push(parts, `${OIDS[oid(s, kv[0])] ?? oid(s, kv[0])}=${content(s, kv[1])}`);
		}

	return join(', ', parts);
}

function key_of(s, spki) {
	let parts = children(s, spki);
	let alg = parts[0], bits = parts[1];
	let a = alg ? children(s, alg) : [];
	let kind = (length(a) && a[0].tag == 0x06) ? OIDS[oid(s, a[0])] : null;

	if (kind == 'EC')
		return 'EC ' + ((a[1]?.tag == 0x06) ? (OIDS[oid(s, a[1])] ?? oid(s, a[1])) : '?');

	if (kind == 'RSA' && bits?.tag == 0x03) {
		// BIT STRING: one byte of unused bits, then SEQUENCE { modulus, exponent }
		let seq = tlv(s, bits.start + 1);
		let n = seq ? children(s, seq)[0] : null;

		if (n) {
			let len = n.end - n.start;

			if (len > 0 && ord(s, n.start) == 0)
				len--;

			return `RSA ${len * 8}`;
		}
	}

	return kind;
}

// PEM (first certificate) or DER -> details, or null.
function parse_cert(data) {
	if (type(data) != 'string' || !length(data))
		return null;

	let der = data;
	let pem = match(data, /-----BEGIN CERTIFICATE-----([^-]+)-----END CERTIFICATE-----/s);

	if (pem)
		der = b64dec(replace(pem[1], /\s+/gs, ''));
	else if (index(data, '-----BEGIN') >= 0)
		return null;

	let cert = tlv(der, 0);
	let tbs = cert ? children(der, cert)[0] : null;
	let f = tbs ? children(der, tbs) : [];

	// [0] version is optional
	if (length(f) && f[0].tag == 0xa0)
		f = slice(f, 1);

	if (length(f) < 6 || f[0].tag != 0x02 || f[3].tag != 0x30 || f[5].tag != 0x30)
		return null;

	let validity = children(der, f[3]);
	let subject = name_of(der, f[4]);
	let issuer = name_of(der, f[2]);

	return {
		format: pem ? 'pem' : 'der',
		// without the sign byte DER adds to a positive serial with the top bit set
		serial: replace(hex(content(der, f[0])), /^00([89a-f])/s, '$1'),
		subject,
		issuer,
		self_signed: subject == issuer,
		not_before: validity[0] ? time_of(der, validity[0]) : null,
		not_after: validity[1] ? time_of(der, validity[1]) : null,
		key: key_of(der, f[5]),
	};
}

// ---- DNS providers --------------------------------------------------------

// The text between the quotes of `<id>_info='…'` (acme.sh's own documentation
// of a DNS API: name, site, then the environment variables it reads).
function info_block(id, text) {
	let open = `${id}_info='`;
	let i = index(text, open);

	if (i < 0)
		return null;

	i += length(open);

	let j = index(substr(text, i), "'");

	return (j < 0) ? null : substr(text, i, j);
}

function parse_provider(id, text) {
	let block = info_block(id, text);

	if (block == null)
		return null;

	// Newer scripts document themselves as a JSON array instead:
	// [{"name":"X_Token","usage":"…","required":"1"}, …]
	if (substr(trim(block), 0, 1) == '[') {
		let doc = null;

		try {
			doc = json(block);
		}
		catch (e) {
		}

		let options = [];

		for (let o in (type(doc) == 'array') ? doc : [])
			if (type(o) == 'object' && match(o.name, /^[A-Za-z_][A-Za-z0-9_]*$/s) && length(options) < 20)
				push(options, {
					name: o.name,
					title: substr(trim(`${o.usage ?? ''}`), 0, 200),
					optional: `${o.required ?? ''}` != '1',
				});

		return { id, name: replace(id, /^dns_/s, ''), site: null, options, alt: [] };
	}

	let ls = split(block, '\n');
	let out = { id, name: trim(ls[0]) || id, site: null, options: [], alt: [] };
	let section = null;

	for (let l in slice(ls, 1)) {
		let h = match(l, /^([A-Za-z]+):\s*(.*)$/s);

		if (h) {
			section = (h[1] == 'Options') ? 'options' : (h[1] == 'OptionsAlt') ? 'alt' : null;

			if (h[1] == 'Site')
				out.site = trim(h[2]);

			continue;
		}

		let o = section ? match(l, /^ ([A-Za-z_][A-Za-z0-9_]*)\s*(.*)$/s) : null;

		if (o && length(out[section]) < 20)
			push(out[section], {
				name: o[1],
				title: substr(trim(o[2]), 0, 200),
				optional: !!match(o[2], /[Oo]ptional/s),
			});
	}

	return out;
}

function providers(ctx) {
	let c = context(ctx);
	let names = lsdir(c.root + DNSAPI_DIR);

	if (names == null)
		return { installed: false, providers: [] };

	let out = [];

	for (let f in sort(names)) {
		let m = match(f, /^(dns_[a-z0-9_]+)\.sh$/s);

		if (!m || !match(m[1], PROVIDER_RE))
			continue;

		let p = parse_provider(m[1], readfile(`${c.root}${DNSAPI_DIR}/${f}`, INFO_BYTES) ?? '');

		if (p)
			push(out, p);
	}

	return { installed: true, providers: sort(out, (a, b) => (lc(a.name) < lc(b.name)) ? -1 : (lc(a.name) > lc(b.name)) ? 1 : 0) };
}

// ---- certificates ----------------------------------------------------------

function as_list(v) {
	if (type(v) == 'array')
		return filter(map(v, x => trim(`${x}`)), x => length(x));

	return (type(v) == 'string') ? filter(split(trim(v), /\s+/s), x => length(x)) : [];
}

function global(c, option) {
	let v = null;

	c.uci?.foreach('acme', 'acme', s => { v ??= s[option]; });

	return v;
}

function state_dir(c) {
	let d = global(c, 'state_dir');

	return (type(d) == 'string' && match(d, PATH_RE) && index(d, '..') < 0) ? d : DEFAULT_STATE_DIR;
}

// Epoch seconds of failed first issuances: the package moves the state of a
// failed issuance to <main domain>[_ecc].failed-<time>.
function failures(c, main) {
	let last = null;
	let n = 0;

	for (let f in lsdir(c.root + state_dir(c)) ?? []) {
		let m = match(f, /\.failed-([0-9]+)$/s);

		if (!m)
			continue;

		let base = replace(substr(f, 0, length(f) - length(m[0])), /_ecc$/s, '');

		if (base == main) {
			n++;

			if (last == null || +m[1] > last)
				last = +m[1];
		}
	}

	return { count: n, last };
}

function files(c, domain) {
	let out = {};

	for (let k, suffix in SUFFIXES)
		if (access(`${c.root}${CERT_DIR}/${domain}${suffix}`, 'r'))
			out[k] = `${CERT_DIR}/${domain}${suffix}`;

	return out;
}

// One entry per configured certificate section, then one per certificate in
// /etc/ssl/acme that no section claims (left from a removed section).
function entry(c, section, domains, enabled, running, now) {
	let main = domains[0];
	let valid = main != null && match(main, DOMAIN_RE) && index(main, '..') < 0;
	let e = {
		section,
		domains,
		enabled,
		running: !!running,
		issued: false,
		files: {},
		failed: { count: 0, last: null },
	};

	if (!valid)
		return e;

	e.files = files(c, main);
	e.failed = failures(c, main);

	let path = e.files.crt ?? e.files.fullchain;
	let cert = path ? parse_cert(readfile(c.root + path)) : null;

	if (cert) {
		e.issued = true;
		e.subject = cert.subject;
		e.issuer = cert.issuer;
		e.not_before = cert.not_before;
		e.not_after = cert.not_after;
		e.key = cert.key;
		e.serial = cert.serial;
		// Let's Encrypt's test CA names itself "(STAGING)" / "Fake LE".
		e.staging = !!match(cert.issuer ?? '', /STAGING|Fake LE/is);
		e.expired = cert.not_after != null && cert.not_after < now;
	}

	return e;
}

function instances(c) {
	let svc = c.ubus?.call('service', 'list', { name: NAME })?.[NAME];
	let out = {};

	// Only the names and the running flag: the environment holds credentials.
	for (let n, inst in svc?.instances ?? {})
		out[n] = !!inst.running;

	return out;
}

// logread lines: "Tue Oct 27 02:33:01 2026 daemon.err hook[6692]: text"
const LOG_LINE = /^(.{24}) ([a-z0-9]+)\.([a-z]+) ([A-Za-z0-9_.-]+)(\[[0-9]+\])?: (.*)$/s;

function parse_log(text) {
	let out = [];
	let pem = false;

	for (let l in lines(text)) {
		let m = match(l, LOG_LINE);

		if (!m || !LOG_TAGS[m[4]])
			continue;

		// The issued certificate is echoed in PEM form: not worth the space.
		if (match(m[6], /^-----BEGIN /s))
			pem = true;
		else if (match(m[6], /^-----END /s))
			pem = false;
		else if (!pem)
			push(out, { time: m[1], level: m[3], text: trim(m[6]) });
	}

	return slice(out, -LOG_LINES);
}

function status(ctx) {
	let c = context(ctx);
	let now = ctx?.now ?? time();
	let run = instances(c);
	let certs = [];
	let claimed = {};

	c.uci?.foreach('acme', 'cert', s => {
		let domains = as_list(s.domains);
		let on = !(s.enabled == '0' || s.enabled === false);

		if (length(domains))
			claimed[domains[0]] = true;

		push(certs, entry(c, s['.name'], domains, on, run[s['.name']], now));
	});

	for (let f in lsdir(c.root + CERT_DIR) ?? []) {
		let m = match(f, /^(.+)\.fullchain\.crt$/s);

		if (m && !claimed[m[1]] && match(m[1], DOMAIN_RE) && index(m[1], '..') < 0)
			push(certs, entry(c, null, [ m[1] ], false, false, now));
	}

	let cron = readfile(c.root + '/etc/crontabs/root') ?? '';

	return {
		installed: !!access(c.root + INIT, 'x'),
		now,
		email: !!length(global(c, 'account_email') ?? ''),
		running: length(filter(values(run), v => v)) > 0,
		scheduled: index(cron, INIT) >= 0,
		boot: length(filter(lsdir(c.root + '/etc/rc.d') ?? [], f => match(f, /^S[0-9]+acme$/s))) > 0,
		certs,
		log: parse_log(c.run([ '/sbin/logread', '-l', '600' ])),
		job: job_status(c, NAME),
	};
}

// ---- actions ---------------------------------------------------------------

function usable(c) {
	return access(c.root + INIT, 'x');
}

// Issue or renew every enabled certificate. The init script returns at once
// (the work runs under procd); progress shows in status and the log. It
// refuses to start without an account email.
function renew(ctx) {
	let c = context(ctx);

	if (!usable(c) || !length(global(c, 'account_email') ?? ''))
		return STATUS.NOT_SUPPORTED;

	return start(c, NAME, [ INIT, 'renew' ]);
}

function abort(ctx) {
	let c = context(ctx);

	return usable(c) ? start(c, NAME, [ INIT, 'abort' ]) : STATUS.NOT_SUPPORTED;
}

// The nightly renewal is a cron entry the init script adds when started.
function schedule(ctx, enable) {
	let c = context(ctx);

	if (!usable(c))
		return STATUS.NOT_SUPPORTED;

	if (type(enable) != 'bool')
		return STATUS.INVALID_ARGUMENT;

	return start(c, NAME, enable
		? [ '/bin/sh', '-c', `${INIT} enable && ${INIT} start` ]
		: [ '/bin/sh', '-c', `${INIT} stop; ${INIT} disable` ]);
}

export { parse_cert, parse_provider, parse_log, providers, status, renew, abort, schedule };
