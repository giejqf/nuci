// SPDX-License-Identifier: Apache-2.0
// Private in-memory Registry V2 fixture. No external account or registry access.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
export async function dockerRegistry() {
	const blobs = new Map<string, Buffer>(),
		uploads = new Map<string, Buffer>(),
		manifests = new Map<string, { body: Buffer; type: string }>();
	let authenticated = 0,
		denied = 0;
	const digest = (body: Buffer) => 'sha256:' + createHash('sha256').update(body).digest('hex');
	async function handle(req: IncomingMessage, res: ServerResponse) {
		res.setHeader('Docker-Distribution-API-Version', 'registry/2.0');
		if (
			req.headers.authorization !==
			'Basic ' + Buffer.from('nuci:nuci-registry-fixture').toString('base64')
		) {
			denied++;
			res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="nuci-fixture"' }).end();
			return;
		}
		authenticated++;
		const url = new URL(req.url ?? '/', 'http://localhost'),
			path = decodeURIComponent(url.pathname),
			parts: Buffer[] = [];
		let size = 0;
		for await (const part of req) {
			const value = Buffer.from(part as Uint8Array);
			size += value.length;
			if (size > 8 * 1024 * 1024) {
				res.writeHead(413).end();
				return;
			}
			parts.push(value);
		}
		const body = Buffer.concat(parts);
		if (path === '/v2/' || path === '/v2') {
			res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
			return;
		}
		const uploadStart = path.match(/^\/v2\/(.+)\/blobs\/uploads\/?$/);
		if (uploadStart && req.method === 'POST') {
			const id = randomUUID(),
				location = `/v2/${uploadStart[1]}/blobs/uploads/${id}`;
			uploads.set(id, Buffer.alloc(0));
			res.writeHead(202, {
				Location: location,
				'Docker-Upload-UUID': id,
				Range: '0-0',
			}).end();
			return;
		}
		const uploading = path.match(/^\/v2\/(.+)\/blobs\/uploads\/([^/]+)$/);
		if (uploading) {
			const id = uploading[2]!,
				prior = uploads.get(id);
			if (!prior) {
				res.writeHead(404).end();
				return;
			}
			const content = Buffer.concat([prior, body]);
			if (content.length > 8 * 1024 * 1024) {
				res.writeHead(413).end();
				return;
			}
			if (req.method === 'PATCH') {
				uploads.set(id, content);
				res.writeHead(202, {
					Location: path,
					'Docker-Upload-UUID': id,
					Range: `0-${Math.max(0, content.length - 1)}`,
				}).end();
				return;
			}
			if (req.method === 'PUT') {
				const sum = digest(content);
				if (url.searchParams.get('digest') !== sum) {
					res.writeHead(400).end();
					return;
				}
				blobs.set(sum, content);
				uploads.delete(id);
				res.writeHead(201, {
					Location: `/v2/${uploading[1]}/blobs/${sum}`,
					'Docker-Content-Digest': sum,
				}).end();
				return;
			}
		}
		const blob = path.match(/^\/v2\/(.+)\/blobs\/(sha256:[a-f0-9]{64})$/);
		if (blob && (req.method === 'GET' || req.method === 'HEAD')) {
			const content = blobs.get(blob[2]!);
			if (!content) {
				res.writeHead(404).end();
				return;
			}
			res.writeHead(200, {
				'Content-Type': 'application/octet-stream',
				'Content-Length': content.length,
				'Docker-Content-Digest': blob[2]!,
			});
			res.end(req.method === 'HEAD' ? undefined : content);
			return;
		}
		const manifest = path.match(/^\/v2\/(.+)\/manifests\/([^/]+)$/);
		if (manifest) {
			const repo = manifest[1]!,
				ref = manifest[2]!;
			if (req.method === 'PUT') {
				const type =
						req.headers['content-type'] ??
						'application/vnd.docker.distribution.manifest.v2+json',
					sum = digest(body),
					value = { body, type };
				manifests.set(repo + ':' + ref, value);
				manifests.set(repo + ':' + sum, value);
				res.writeHead(201, { Location: path, 'Docker-Content-Digest': sum }).end();
				return;
			}
			if (req.method === 'GET' || req.method === 'HEAD') {
				const value = manifests.get(repo + ':' + ref);
				if (!value) {
					res.writeHead(404).end();
					return;
				}
				res.writeHead(200, {
					'Content-Type': value.type,
					'Content-Length': value.body.length,
					'Docker-Content-Digest': digest(value.body),
				});
				res.end(req.method === 'HEAD' ? undefined : value.body);
				return;
			}
		}
		res.writeHead(404, { 'Content-Type': 'application/json' }).end(
			'{"errors":[{"code":"NAME_UNKNOWN"}]}',
		);
	}
	const server = createServer((req, res) => {
		void handle(req, res).catch(() => {
			if (!res.headersSent) res.writeHead(500);
			res.end();
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '0.0.0.0', resolve);
	});
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('registry address');
	return {
		port: address.port,
		counts: () => ({ authenticated, denied, blobs: blobs.size, manifests: manifests.size }),
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.closeAllConnections();
				server.close((e) => (e ? reject(e) : resolve()));
			}),
	};
}
