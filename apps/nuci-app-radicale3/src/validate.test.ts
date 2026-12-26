// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import {
	absolutePath,
	charset,
	decimal,
	hostPort,
	isVolatile,
	tlsProtocols,
	username,
	webLink,
} from './validate';

vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));

const accepts = (validate: (v: string) => string | null, values: string[]) => {
	for (const v of values) expect(validate(v), v).toBeNull();
};
const refuses = (validate: (v: string) => string | null, key: string, values: string[]) => {
	for (const v of values) expect(validate(v), v).toBe(`app.radicale3.err.${key}`);
};

describe('radicale3 validators', () => {
	it('checks listen addresses', () => {
		accepts(hostPort, ['', '127.0.0.1:5232', '[::1]:5232', '0.0.0.0:65535', 'router.lan:80']);
		refuses(hostPort, 'hostPort', ['127.0.0.1:0', 'bad', '::1:5232', '[1.2.3.4]:80', 'a b:80']);
	});

	it('checks numbers, paths, TLS versions and character sets', () => {
		accepts(decimal, ['', '30', '0.5']);
		refuses(decimal, 'decimal', ['-1', '1,5', 'x', '.']);
		accepts(absolutePath, ['', '/srv/radicale3', '/mnt/usb disk/a..b']);
		refuses(absolutePath, 'path', ['relative/path', '/etc/../shadow', '/a\nb']);
		accepts(tlsProtocols, ['', 'ALL -SSLv3 -TLSv1 -TLSv1.1', 'TLSv1.2 +TLSv1.3']);
		refuses(tlsProtocols, 'protocol', ['PROTOCOL_TLSv1_2', 'TLSv1.4', 'ALL,-TLSv1']);
		accepts(charset, ['', 'utf-8', 'iso8859-1']);
		refuses(charset, 'charset', ['8bit', 'utf 8']);
	});

	it('checks user names', () => {
		accepts(username(['bob']), ['alice.1', 'alice@example.org', '_x']);
		refuses(username([]), 'userChars', ['', 'bad user', 'a:b', '-a', '#a']);
		refuses(username(['bob']), 'userDuplicate', ['bob']);
	});

	it('knows which folders are in memory', () => {
		for (const f of ['', '/var', '/var/radicale3/data', '/tmp/x'])
			expect(isVolatile(f)).toBe(true);
		for (const f of ['/srv/radicale3', '/variable']) expect(isVolatile(f)).toBe(false);
	});

	it('links to the web interface unless it is loopback only', () => {
		expect(webLink([], false, 'router.lan')).toBeNull();
		expect(webLink(['127.0.0.1:5232', '[::1]:5232'], false, 'router.lan')).toBeNull();
		expect(webLink(['0.0.0.0:5232'], false, '192.168.1.1')).toBe('http://192.168.1.1:5232/');
		expect(webLink(['[::]:5232'], false, '[fd00::1]')).toBe('http://[fd00::1]:5232/');
		expect(webLink(['127.0.0.1:1', '192.168.1.1:5443'], true, 'x')).toBe(
			'https://192.168.1.1:5443/',
		);
	});
});
