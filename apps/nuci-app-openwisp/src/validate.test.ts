// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { pathOk, tagOk, uintOk, urlOk } from './validate';

describe('openwisp validators', () => {
	it('validates controller URLs and integers', () => {
		expect(urlOk('https://openwisp2.example.org')).toBe(true);
		expect(urlOk('http://127.0.0.1:8000')).toBe(true);
		expect(urlOk('ftp://example.org')).toBe(false);
		expect(urlOk('not a url')).toBe(false);
		expect(uintOk('120')).toBe(true);
		expect(uintOk('-5')).toBe(false);
	});

	it('validates file paths and device tags', () => {
		expect(pathOk('/etc/ssl/certs/ca-certificates.crt')).toBe(true);
		expect(pathOk('/etc/../shadow')).toBe(false);
		expect(tagOk('branch-office_1')).toBe(true);
		expect(tagOk('bad tag')).toBe(false);
	});
});
