// SPDX-License-Identifier: Apache-2.0
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
const home = process.env.NUCI_BASICSTATION_LAB ?? '/tmp/nuci-basicstation-lab';
import { createHash } from 'node:crypto';
const events = [];
function frame(value, opcode = 1) {
	const body = Buffer.from(value),
		head = Buffer.alloc(body.length < 126 ? 2 : 4);
	head[0] = 128 | opcode;
	head[1] = body.length < 126 ? body.length : 126;
	if (head.length === 4) head.writeUInt16BE(body.length, 2);
	return Buffer.concat([head, body]);
}
function handler(req, res) {
	if (req.url === '/update-info' && req.method === 'POST') {
		let bytes = 0,
			data = '';
		req.on('data', (chunk) => {
			bytes += chunk.length;
			if (bytes > 16384) {
				req.destroy();
				return;
			}
			data += chunk;
		});
		req.on('end', () => {
			let payload;
			try {
				payload = JSON.parse(data);
			} catch {
				res.writeHead(400);
				res.end();
				return;
			}
			events.push({
				path: req.url,
				payload,
				tokenMatched:
					req.headers.authorization === 'Bearer nuci-basicstation-public-fixture-token',
				clientAuthenticated: !!req.socket.authorized,
			});
			res.setHeader('Content-Type', 'application/octet-stream');
			res.end(Buffer.alloc(14));
		});
		return;
	}
	if (req.url === '/events') {
		res.setHeader('Content-Type', 'application/json');
		res.end(JSON.stringify(events));
	} else if (req.url === '/reset') {
		events.length = 0;
		res.end('ok');
	} else {
		res.statusCode = 404;
		res.end();
	}
}
const server = http.createServer(handler),
	secure = https.createServer(
		{
			key: readFileSync(home + '/server.key'),
			cert: readFileSync(home + '/server.crt'),
			ca: readFileSync(home + '/ca.crt'),
			requestCert: true,
			rejectUnauthorized: false,
		},
		handler,
	);
function upgrade(req, socket, head) {
	const key = req.headers['sec-websocket-key'];
	if (typeof key !== 'string') {
		socket.destroy();
		return;
	}
	const accept = createHash('sha1')
		.update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
		.digest('base64');
	socket.write(
		'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
			accept +
			'\r\n\r\n',
	);
	let pending = head;
	socket.on('error', () => {});
	function read() {
		while (pending.length >= 2) {
			const opcode = pending[0] & 15,
				masked = !!(pending[1] & 128);
			let len = pending[1] & 127,
				offset = 2;
			if (len === 126) {
				if (pending.length < 4) return;
				len = pending.readUInt16BE(2);
				offset = 4;
			} else if (len === 127) {
				socket.destroy();
				return;
			}
			if (masked) offset += 4;
			if (pending.length < offset + len) return;
			const data = Buffer.from(pending.subarray(offset, offset + len));
			if (masked) for (let i = 0; i < len; i++) data[i] ^= pending[offset - 4 + (i % 4)];
			pending = pending.subarray(offset + len);
			if (opcode === 8) {
				socket.end(frame('', 8));
				return;
			}
			if (opcode === 9) {
				socket.write(frame(data, 10));
				continue;
			}
			if (opcode !== 1) continue;
			let value;
			try {
				value = JSON.parse(data.toString());
			} catch {
				continue;
			}
			events.push({
				path: req.url,
				payload: value,
				tokenMatched:
					req.headers.authorization === 'Bearer nuci-basicstation-public-fixture-token',
				clientAuthenticated: !!socket.authorized,
			});
			if (events.length > 100) events.shift();
			if (req.url === '/router-info') {
				socket.write(
					frame(
						JSON.stringify({
							router: value.router,
							muxs: '::1',
							uri: socket.encrypted
								? 'wss://10.0.2.2:8999/mux'
								: 'ws://10.0.2.2:8998/mux',
						}),
					),
				);
				socket.end(frame('', 8));
			}
		}
	}
	socket.on('data', (chunk) => {
		pending = Buffer.concat([pending, chunk]);
		read();
	});
	read();
}
server.on('upgrade', upgrade);
secure.on('upgrade', upgrade);
secure.listen(8999, '127.0.0.1');
server.listen(8998, '127.0.0.1', () =>
	process.stdout.write('Private Basic Station LNS fixture listening\n'),
);
