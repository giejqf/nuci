// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import en from './en.json';
import { directory, fitsRequest, hostname, squidFile } from './squid';

const cases = [
	[
		squidFile,
		['/etc/squid/squid.conf', '/etc/squid/mime.conf'],
		[
			'',
			'/tmp/squid.conf',
			'/etc/squid/../passwd',
			'/etc/squid/sub/file.conf',
			'/etc/squid/a\nb',
		],
	],
	[
		directory,
		['', '/tmp/squid', '/tmp/a..b'],
		['relative/dir', '/tmp/../etc', '/tmp/a b', '/a\nb'],
	],
	[hostname, ['', 'OpenWrt', 'proxy.example.lan'], ['a b', 'proxy\nacl', 'x'.repeat(256)]],
	[
		fitsRequest,
		['', 'acl localnet src 10.0.0.0/8\n'.repeat(1000)],
		['x'.repeat(65000), '\t'.repeat(33000)],
	],
] as const;

test.each(cases)('validator %#', (validate, good, bad) => {
	for (const v of good) expect(validate(v), v.slice(0, 40)).toBeNull();
	for (const v of bad) expect(en, v.slice(0, 40)).toHaveProperty([validate(v)!]);
});
