// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { derivedIntervals, identifier, missing, path, tag, uciPaths, url } from './validate';

const ok = (validate: (v: string) => string | null, values: string[]) => {
	for (const v of values) expect(validate(v), v).toBeNull();
};
const bad = (validate: (v: string) => string | null, key: string, values: string[]) => {
	for (const v of values) expect(validate(v), v).toBe(`openwisp.${key}`);
};

describe('openwisp validators', () => {
	it('checks the controller address', () => {
		ok(url, ['', 'https://openwisp2.example.org', 'http://127.0.0.1:8000']);
		bad(url, 'err_url', ['ftp://example.org', 'not a url', 'https://a b']);
	});

	it('checks paths, tags, identifiers and uci paths', () => {
		ok(path, ['', '/etc/ssl/certs/ca-certificates.crt', '/usr/bin/a..b']);
		bad(path, 'err_path', ['/etc/../shadow', 'x', '/a b']);
		ok(tag, ['branch-office_1']);
		bad(tag, 'err_tag', ['bad tag', '']);
		ok(identifier, ['', '8cc6cbe4-8a24-4f1c-9b6a-6ae1b1a7a1c4', 'd41d8cd98f00b204']);
		bad(identifier, 'err_identifier', ['a b', "x'"]);
		ok(uciPaths, ['', 'system.@led network.loopback', 'openvpn']);
		bad(uciPaths, 'err_unmanaged', ['system.@led,network', 'a  b', 'x;y']);
	});

	it('derives the intervals the way the agent does', () => {
		expect(derivedIntervals('')).toEqual({ management: '10', registration: '30' });
		expect(derivedIntervals('180')).toEqual({ management: '15', registration: '45' });
	});

	it('knows what the agent cannot start without', () => {
		const none = { url: '', secret: '', uuid: '', key: '' };
		expect(missing(none)).toBe('openwisp.missing_url');
		expect(missing({ ...none, url: 'https://a' })).toBe('openwisp.missing_secret');
		expect(missing({ ...none, url: 'https://a', uuid: 'u' })).toBe('openwisp.missing_secret');
		expect(missing({ ...none, url: 'https://a', uuid: 'u', key: 'k' })).toBeNull();
		expect(missing({ ...none, url: 'https://a', secret: 's' })).toBeNull();
	});
});
