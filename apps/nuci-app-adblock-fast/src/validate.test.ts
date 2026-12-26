// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { BACKENDS, cacheDir, feedUrl, instance, interfaceName } from './validate';
test('feed downloads accept HTTP(S) URLs without user information', () => {
	for (const v of ['', 'https://example.org/list', 'http://10.0.2.2:18080/list'])
		expect(feedUrl(v)).toBeNull();
	for (const v of [
		'file:///etc/shadow',
		'ftp://example.org/list',
		'https://user:pw@example.org',
		'invalid',
	])
		expect(feedUrl(v)).toBe('adblock-fast.invalid_url');
});
test('feed URLs with white space or line breaks are refused', () => {
	for (const v of ['https://example.org/a b', 'https://example.org/a\nb', ' https://example.org'])
		expect(feedUrl(v)).toBe('adblock-fast.invalid_url');
});
test('resolver instances are *, -, an index or a section name', () => {
	for (const v of ['*', '-', '0', 'cfg01411c', 'guest_dns']) expect(instance(v)).toBeNull();
	for (const v of ['', 'a b', '**', '@dnsmasq[0]', 'a\nb'])
		expect(instance(v)).toBe('adblock-fast.invalid_instance');
});
test('interfaces and the cache directory', () => {
	for (const v of ['lan', 'guest-net', 'br.10']) expect(interfaceName(v)).toBeNull();
	for (const v of ['', 'lan wan', 'lan;', 'a\n'])
		expect(interfaceName(v)).toBe('adblock-fast.invalid_interface');
	for (const v of ['', '/etc', '/mnt/sda1/adblock-fast']) expect(cacheDir(v)).toBeNull();
	for (const v of ['/', 'etc', '/etc/', '/etc/../tmp', '/a b', '/etc\n'])
		expect(cacheDir(v)).toBe('adblock-fast.invalid_dir');
});
test('the default backend comes first', () => expect(BACKENDS[0]).toBe('dnsmasq.servers'));
