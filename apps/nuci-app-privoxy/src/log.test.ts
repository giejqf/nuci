// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { logLines } from './log';

it('reads Privoxy messages and requests', () => {
	const request =
		'192.168.1.5 - - [25/Dec/2026:05:01:51 +0000] "GET http://example.com/ HTTP/1.1" 200 5';
	expect(
		logLines([
			'2026-12-25 05:01:51.116 ffffa2b80d30 Info: Listening on port 8118 on IP address 192.168.1.1',
			'2026-12-25 05:01:52.000 ffffa2b80d30 Fatal error: invalid bind port spec 8198',
			'2026-12-25 05:01:52.000 ffffa2b80d30 Connect: Waiting for the next client connection',
			request,
			'something else',
		]).map(({ time, level, source, msg }) => [time, level, source, msg]),
	).toEqual([
		['05:01:51', 6, undefined, 'Listening on port 8118 on IP address 192.168.1.1'],
		['05:01:52', 2, 'Fatal error', 'invalid bind port spec 8198'],
		['05:01:52', 7, 'Connect', 'Waiting for the next client connection'],
		['05:01:51', 6, '192.168.1.5', '"GET http://example.com/ HTTP/1.1" 200 5'],
		['', 6, undefined, 'something else'],
	]);
});
