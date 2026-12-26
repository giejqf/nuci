// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import type { Validator } from '@nuci/ui';
import {
	access,
	configDir,
	email,
	fileName,
	forward,
	forwardSocks,
	headers,
	listen,
	logDir,
	manual,
	url,
} from './validate';

function cases(rule: Validator, good: string[], bad: string[]) {
	for (const v of ['', ...good]) expect([v, rule(v)]).toEqual([v, null]);
	for (const v of bad)
		expect([v, rule(v)]).toEqual([v, expect.stringMatching(/^privoxy\.err\./)]);
}

describe('privoxy validators', () => {
	it('checks where to listen and who may connect', () => {
		cases(
			listen,
			['127.0.0.1:8118', '[::1]:8118', 'router.lan:8118'],
			['8118', ':8118', '127.0.0.1', '127.0.0.1:0', '::1:8118', '999.0.0.1:8118'],
		);
		cases(
			access,
			[
				'192.168.1.0/24',
				'192.168.1.0/24 10.0.0.0/8',
				'[2001:db8::]/32',
				'localhost',
				'10.0.0.1:80',
			],
			['2001:db8::/32', '10.0.0.0/33', '10.0.0.0/', '10.0.0.1 10.0.0.2 10.0.0.3', 'bad;rule'],
		);
	});

	it('checks forwarding rules by their number of words', () => {
		cases(
			forward,
			[
				'/ 10.0.0.1:8080',
				'.example.com .',
				'/ user:pw@proxy.example:3128',
				'/ [2001:db8::1]:80',
			],
			['/', '/ 10.0.0.1:8080 .', '/ 10.0.0.1:99999', '/  .'],
		);
		cases(
			forwardSocks,
			[
				'/ 127.0.0.1:9050 .',
				'.onion user:pw@127.0.0.1:9050 .',
				'/ 127.0.0.1:9050 proxy.example:80',
			],
			['/ 127.0.0.1:9050', '/ . .', '/ 127.0.0.1:9050 . x'],
		);
	});

	it('keeps shared directories out of reach of the init script', () => {
		cases(
			configDir,
			['/etc/privoxy', '/etc/privoxy/templates', '/mnt/usb/privoxy'],
			[
				'/etc',
				'/etc/config',
				'/tmp',
				'/',
				'/etc/privoxy/..',
				'/root/x',
				'etc/privoxy',
				'/mnt/a b',
			],
		);
		cases(
			logDir,
			['/var/log', '/tmp/privoxy', '/mnt/usb/logs'],
			['/etc', '/var', '/var/log/../..'],
		);
		cases(fileName, ['privoxy.log', 'user.action'], ['../shadow', '.hidden', 'a/b', 'a b']);
	});

	it('checks contact details and header order', () => {
		cases(email, ['admin@example.org'], ['admin', 'a b@example.org']);
		cases(url, ['https://example.org/info'], ['example.org', 'ftp://example.org']);
		cases(manual, ['https://example.org/', '/usr/share/doc/privoxy'], ['doc/privoxy']);
		cases(headers, ['Host User-Agent Accept'], ['Host, Accept', 'Host  Accept']);
	});
});
