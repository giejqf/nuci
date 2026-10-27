// SPDX-License-Identifier: Apache-2.0
// A minimal RFC 8555 ACME server for e2e (app-acme.spec.ts): it accepts any
// account, gives out http-01 challenges for the names it is asked about,
// checks the token file on the router (through the forwarded web port) and
// signs the CSR with a throwaway CA made with openssl for this run. Request
// signatures are not verified: it exists to exercise the router's client
// (acme.sh) and NuCI's view of the result, not to be a CA.
// The router trusts the CA by having it appended to its CA bundle by the spec.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface AcmeStub {
	/** The ACME directory URL (give it to acme.sh as `acme_server`). */
	url: string;
	/** PEM of the CA that signed the TLS certificate and signs the issued ones. */
	ca: string;
	/** Domains of the orders that were finalized. */
	issued: string[][];
	/** Challenge fetches that failed: [domain, reason]. */
	failures: [string, string][];
	close(): Promise<void>;
}

interface Authz {
	domain: string;
	token: string;
	status: 'pending' | 'valid' | 'invalid';
}
interface Order {
	domains: string[];
	authz: string[];
	status: 'pending' | 'ready' | 'valid';
	cert?: string;
}

function pki(ip: string) {
	const dir = mkdtempSync(join(tmpdir(), 'nuci-acme-'));
	const f = (n: string) => join(dir, n);
	const ssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' });
	const ec = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
	ssl(
		'req',
		'-x509',
		...ec,
		'-keyout',
		f('ca.key'),
		'-out',
		f('ca.pem'),
		'-days',
		'2',
		'-subj',
		'/O=NuCI e2e/CN=NuCI e2e (STAGING) CA',
	);
	const sign = (csr: string, extfile: string, out: string, days = '90') =>
		ssl(
			'x509',
			'-req',
			'-in',
			csr,
			'-CA',
			f('ca.pem'),
			'-CAkey',
			f('ca.key'),
			'-CAcreateserial',
			'-days',
			days,
			'-sha256',
			'-extfile',
			extfile,
			'-out',
			out,
		);
	// The server's own certificate (what the router's TLS client verifies).
	ssl('req', ...ec, '-keyout', f('srv.key'), '-out', f('srv.csr'), '-subj', `/CN=${ip}`);
	writeFileSync(
		f('srv.ext'),
		`subjectAltName=IP:${ip}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\n`,
	);
	sign(f('srv.csr'), f('srv.ext'), f('srv.pem'), '2');
	return {
		ca: readFileSync(f('ca.pem'), 'utf8'),
		cert: readFileSync(f('srv.pem')),
		key: readFileSync(f('srv.key')),
		/** Issue a leaf for a DER CSR; the names come from the order, not the CSR. */
		leaf(csrDer: Buffer, names: string[]): string {
			writeFileSync(f('leaf.der'), csrDer);
			ssl('req', '-inform', 'DER', '-in', f('leaf.der'), '-out', f('leaf.csr'));
			writeFileSync(
				f('leaf.ext'),
				`subjectAltName=${names.map((n) => `DNS:${n}`).join(',')}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth,clientAuth\n`,
			);
			sign(f('leaf.csr'), f('leaf.ext'), f('leaf.pem'));
			return readFileSync(f('leaf.pem'), 'utf8');
		},
		done: () => rmSync(dir, { recursive: true, force: true }),
	};
}

export async function startAcmeStub(opts: {
	port: number;
	/** Address the router reaches this host on (and the TLS certificate is for). */
	publicHost: string;
	/** Where the router's web server answers on this host: the challenge file is fetched from it. */
	routerHttpPort: number;
}): Promise<AcmeStub> {
	const keys = pki(opts.publicHost);
	const base = `https://${opts.publicHost}:${opts.port}`;
	const issued: string[][] = [];
	const failures: [string, string][] = [];
	const authzs = new Map<string, Authz>();
	const orders = new Map<string, Order>();
	let seq = 0;

	const authzObject = (id: string) => {
		const a = authzs.get(id)!;
		return {
			identifier: { type: 'dns', value: a.domain },
			status: a.status,
			expires: new Date(Date.now() + 864e5).toISOString(),
			challenges: [challengeObject(id)],
		};
	};
	const challengeObject = (id: string) => {
		const a = authzs.get(id)!;
		return { type: 'http-01', url: `${base}/chall/${id}`, status: a.status, token: a.token };
	};
	const orderObject = (id: string) => {
		const o = orders.get(id)!;
		return {
			status: o.status,
			expires: new Date(Date.now() + 864e5).toISOString(),
			identifiers: o.domains.map((value) => ({ type: 'dns', value })),
			authorizations: o.authz.map((a) => `${base}/authz/${a}`),
			finalize: `${base}/finalize/${id}`,
			...(o.cert ? { certificate: `${base}/cert/${id}` } : {}),
		};
	};

	// http-01: the token file must be served by the router, with the token as its start.
	async function validate(id: string) {
		const a = authzs.get(id)!;
		try {
			const res = await fetch(
				`http://127.0.0.1:${opts.routerHttpPort}/.well-known/acme-challenge/${a.token}`,
				{ signal: AbortSignal.timeout(10_000) },
			);
			const body = (await res.text()).trim();
			if (res.ok && body.startsWith(`${a.token}.`)) a.status = 'valid';
			else {
				a.status = 'invalid';
				failures.push([a.domain, `HTTP ${res.status}`]);
			}
		} catch (e) {
			a.status = 'invalid';
			failures.push([a.domain, String(e)]);
		}
		for (const o of orders.values())
			if (o.status === 'pending' && o.authz.every((x) => authzs.get(x)!.status === 'valid'))
				o.status = 'ready';
	}

	function reply(
		res: ServerResponse,
		code: number,
		body: unknown,
		headers: Record<string, string> = {},
	) {
		res.writeHead(code, {
			'content-type':
				typeof body === 'string' ? 'application/pem-certificate-chain' : 'application/json',
			'replay-nonce': Buffer.from(String(++seq) + Math.random()).toString('base64url'),
			'cache-control': 'no-store',
			...headers,
		});
		res.end(
			body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
		);
	}

	function handle(req: IncomingMessage, res: ServerResponse, jws: { payload: unknown } | null) {
		const path = new URL(req.url ?? '/', base).pathname;
		const payload = (jws?.payload ?? null) as Record<string, unknown> | null;
		const [, kind = '', id = ''] = path.split('/');
		if (path === '/dir')
			return reply(res, 200, {
				newNonce: `${base}/nonce`,
				newAccount: `${base}/acct`,
				newOrder: `${base}/order`,
				revokeCert: `${base}/revoke`,
				keyChange: `${base}/key-change`,
				meta: { termsOfService: `${base}/tos` },
			});
		if (path === '/nonce') return reply(res, 200, undefined);
		if (path === '/acct')
			return reply(
				res,
				201,
				{ status: 'valid', contact: payload?.contact ?? [] },
				{
					location: `${base}/acct/1`,
				},
			);
		if (path === '/order') {
			const ids = (payload?.identifiers ?? []) as { value: string }[];
			const oid = String(++seq);
			const authz = ids.map((i, n) => {
				const aid = `${oid}-${n}`;
				authzs.set(aid, {
					domain: i.value,
					token: Buffer.from(`${aid}-${Math.random()}`).toString('base64url'),
					status: 'pending',
				});
				return aid;
			});
			orders.set(oid, {
				domains: ids.map((i) => i.value),
				authz,
				status: 'pending',
			});
			return reply(res, 201, orderObject(oid), { location: `${base}/order/${oid}` });
		}
		if (kind === 'authz' && authzs.has(id)) return reply(res, 200, authzObject(id));
		if (kind === 'chall' && authzs.has(id)) {
			// A POST with a body ({}) means "I am ready"; an empty payload only reads.
			if (payload && authzs.get(id)!.status === 'pending') void validate(id);
			return reply(res, 200, challengeObject(id), { link: `<${base}/authz/${id}>;rel="up"` });
		}
		if (kind === 'order' && orders.has(id)) return reply(res, 200, orderObject(id));
		if (kind === 'finalize' && orders.has(id)) {
			const o = orders.get(id)!;
			if (o.status !== 'ready')
				return reply(res, 403, {
					type: 'urn:ietf:params:acme:error:orderNotReady',
					detail: 'order is not ready',
				});
			const csr = Buffer.from(String(payload?.csr ?? ''), 'base64url');
			o.cert = keys.leaf(csr, o.domains) + keys.ca;
			o.status = 'valid';
			issued.push(o.domains);
			return reply(res, 200, orderObject(id), { location: `${base}/order/${id}` });
		}
		if (kind === 'cert' && orders.get(id)?.cert) return reply(res, 200, orders.get(id)!.cert!);
		return reply(res, 404, { type: 'urn:ietf:params:acme:error:malformed', detail: path });
	}

	const server = createServer({ cert: keys.cert, key: keys.key }, (req, res) => {
		const chunks: Buffer[] = [];
		req.on('data', (c: Buffer) => chunks.push(c));
		req.on('end', () => {
			let jws: { payload: unknown } | null = null;
			const raw = Buffer.concat(chunks).toString();
			if (req.method === 'POST' && raw) {
				try {
					const j = JSON.parse(raw) as { payload?: string };
					const text = j.payload ? Buffer.from(j.payload, 'base64url').toString() : '';
					jws = { payload: text ? JSON.parse(text) : null };
				} catch {
					return reply(res, 400, { type: 'urn:ietf:params:acme:error:malformed' });
				}
			}
			try {
				handle(req, res, jws);
			} catch (e) {
				reply(res, 500, {
					type: 'urn:ietf:params:acme:error:serverInternal',
					detail: String(e),
				});
			}
		});
	});
	const sockets = new Set<import('node:stream').Duplex>();
	server.on('connection', (s) => {
		sockets.add(s);
		s.on('close', () => sockets.delete(s));
	});
	await new Promise<void>((resolve) => server.listen(opts.port, '0.0.0.0', resolve));
	return {
		url: `${base}/dir`,
		ca: keys.ca,
		issued,
		failures,
		close: () =>
			new Promise((resolve) => {
				keys.done();
				server.close(() => resolve());
				for (const s of sockets) s.destroy();
			}),
	};
}
