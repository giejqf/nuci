// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	destination,
	filePath,
	headerName,
	loginUser,
	plainWord,
	statKey,
	upstreamProxy,
} from './tinyproxy';

describe('tinyproxy values', () => {
	it('accepts the upstream proxies tinyproxy can parse', () => {
		for (const v of [
			'',
			'10.0.0.1:8080',
			'proxy.example.net:3128',
			'user:pa/ss!@proxy.example.net:3128',
			'socks5 10.0.0.1:1080',
		])
			expect(upstreamProxy(v), v).toBeNull();
		for (const v of [
			'proxy.example.net',
			'[2001:db8::1]:3128',
			'proxy:99999',
			'proxy:0',
			'http://proxy:80',
			'proxy:80 "x"',
			'proxy:80\nPort 1',
		])
			expect(upstreamProxy(v), v).not.toBeNull();
	});

	it('accepts hosts, domains and networks as destinations and clients', () => {
		for (const v of ['', 'example.org', '.example.org', '10.0.0.0/8', '2001:db8::/32'])
			expect(destination(v), v).toBeNull();
		for (const v of ['.', '999.1.1.1', '10.0.0.0/40', 'a b', 'x"', 'bad/host'])
			expect(destination(v), v).not.toBeNull();
	});

	it('refuses words, headers and paths that break the configuration file', () => {
		expect(plainWord('us-er.S_1')).toBeNull();
		for (const v of ['pa ss', 'pa#ss', 'pa@ss', 'päss', 'a\nb'])
			expect(plainWord(v), v).not.toBeNull();
		expect(headerName('User-Agent')).toBeNull();
		expect(headerName('User Agent')).not.toBeNull();
		expect(filePath('/etc/tinyproxy/filter')).toBeNull();
		expect(filePath('filter')).not.toBeNull();
	});

	it('knows the rows of the statistics page and the user of a login', () => {
		expect(statKey('Number of requests')).toBe('app.tinyproxy.stats.requests');
		expect(statKey('Refused (high load)')).toBe('app.tinyproxy.stats.refused');
		expect(statKey('Something else')).toBeNull();
		expect(loginUser('alice s3cret')).toBe('alice');
		expect(loginUser(undefined)).toBe('');
	});
});
