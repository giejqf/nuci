// SPDX-License-Identifier: Apache-2.0
import { createSocket } from 'node:dgram';
import type { AddressInfo } from 'node:net';
import { dnsAnswer } from './doh-stub';

/**
 * A local upstream resolver so DNS-blocker tests never use public DNS. It listens
 * on a free port of the host, so labs next to each other do not clash.
 */
export async function startDnsStub(
	records: Record<string, string>,
): Promise<{ port: number; close(): Promise<void> }> {
	const socket = createSocket('udp4');
	socket.on('message', (query, peer) => {
		const answer = dnsAnswer(query, records);
		if (answer) socket.send(answer, peer.port, peer.address);
	});
	await new Promise<void>((resolve, reject) => {
		socket.once('error', reject);
		socket.bind(0, '0.0.0.0', resolve);
	});
	return {
		port: (socket.address() as AddressInfo).port,
		close: () => new Promise((resolve) => socket.close(resolve)),
	};
}
