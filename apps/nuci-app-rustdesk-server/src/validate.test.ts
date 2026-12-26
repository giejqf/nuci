// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { key, network, ports, positive, server, url } from './validate';

test('keys are base64 or a sign for the own key pair', () => {
	for (const v of ['', '_', '-', 'Abc123+/=']) expect(key(v)).toBeNull();
	for (const v of ['bad key!', '--help', 'a_b', 'abc\n'])
		expect(key(v)).toBe('app.rustdesk.err.key');
});

test('download addresses are HTTP(S) URLs', () => {
	for (const v of ['', 'https://rustdesk.example/dl?a=1&b=2']) expect(url(v)).toBeNull();
	for (const v of [
		'ftp://bad',
		'rustdesk.example',
		"https://x/'a'",
		'https://x/a b',
		'https://x/\n',
	])
		expect(url(v)).toBe('app.rustdesk.err.url');
});

test('the local network is one IPv4 network', () => {
	for (const v of ['', '192.168.1.0/24', '0.0.0.0/0']) expect(network(v)).toBeNull();
	for (const v of ['192.168.1.0', '192.168.1.0/33', '256.0.0.0/8', 'fd00::/8', '10.0.0.0/8\n'])
		expect(network(v)).toBe('app.rustdesk.err.network');
});

test('servers are a name or an address with an optional port', () => {
	for (const v of ['relay.example.com', '203.0.113.5:21117', 'relay'])
		expect(server(v)).toBeNull();
	for (const v of ['', '-r', 'relay.example.com:0', 'relay:70000', 'a,b', 'a b', 'relay\n'])
		expect(server(v)).toBe('app.rustdesk.err.host');
});

test('limits are positive decimal numbers', () => {
	for (const v of ['', '32', '0.66']) expect(positive(v)).toBeNull();
	for (const v of ['0', '-1', '1e3', '1,5', 'fast', '1\n'])
		expect(positive(v)).toBe('app.rustdesk.err.positive');
});

test('firewall ports follow the configured ones', () => {
	expect(ports('', '')).toEqual({ tcp: '21115, 21116, 21117, 21118, 21119', udp: '21116' });
	expect(ports('30001', '40000')).toEqual({
		tcp: '30000, 30001, 30003, 40000, 40002',
		udp: '30001',
	});
});
