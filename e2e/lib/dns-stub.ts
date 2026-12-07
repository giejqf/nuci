// SPDX-License-Identifier: Apache-2.0
import { createSocket } from 'node:dgram';
import { dnsAnswer } from './doh-stub';

/** A local upstream resolver so DNS-blocker tests never use public DNS. */
export async function startDnsStub(
	port: number,
	records: Record<string, string>,
): Promise<{ close(): Promise<void> }> {
	const socket = createSocket('udp4');
	socket.on('message', (query, peer) => {
		const answer = dnsAnswer(query, records);
		if (answer) socket.send(answer, peer.port, peer.address);
	});
	await new Promise<void>((resolve, reject) => {
		socket.once('error', reject);
		socket.bind(port, '0.0.0.0', resolve);
	});
	return { close: () => new Promise((resolve) => socket.close(resolve)) };
}
