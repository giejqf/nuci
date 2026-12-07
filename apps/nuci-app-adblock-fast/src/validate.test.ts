// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { feedUrl } from './validate';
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
