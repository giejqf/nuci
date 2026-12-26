// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
// Exercise the real pure validators without importing the UI component barrel.
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { isListening, path, siteUrl, socketMode, tablePrefix, url, webUrl } from './settings';

const accepts = (validate: (v: string) => string | null, values: string[]) => {
	for (const v of values) expect(validate(v), v).toBeNull();
};
const refuses = (validate: (v: string) => string | null, values: string[]) => {
	for (const v of values) expect(validate(v), v).not.toBeNull();
};

describe('OpenList settings', () => {
	it('rejects unsafe file paths, addresses, modes and prefixes', () => {
		accepts(path, ['', '/etc/openlist/cert.pem']);
		refuses(path, ['/', 'relative', '/etc/../shadow', '/etc/x\n']);
		accepts(url, ['', 'https://files.example.org/path']);
		refuses(url, [
			'javascript:alert(1)',
			'http://user:secret@host',
			'file:///etc/shadow',
			'/a',
		]);
		accepts(siteUrl, ['', '/files', 'https://files.example.org']);
		refuses(siteUrl, ['files', '/a b', '/a\n']);
		accepts(socketMode, ['', '660', '0600']);
		refuses(socketMode, ['66', '888', 'rw']);
		accepts(tablePrefix, ['', 'x_']);
		refuses(tablePrefix, ['x-', "x'"]);
	});

	it('knows which listeners are on', () => {
		expect(isListening(undefined, '5244')).toBe(true);
		expect(isListening('', '-1')).toBe(false);
		expect(isListening('-1', '5244')).toBe(false);
	});

	it('links to the committed listener and handles IPv6 and disabled ports', () => {
		expect(webUrl('router.lan', '5244', '-1', false)).toBe('http://router.lan:5244/');
		expect(webUrl('[fd00::1]', '5244', '443', true)).toBe('https://[fd00::1]/');
		expect(webUrl('router.lan', '-1', '8443', false)).toBe('https://router.lan:8443/');
		expect(webUrl('router.lan', '-1', '-1', false)).toBeNull();
		// Without an HTTPS listener there is nothing to redirect to.
		expect(webUrl('router.lan', '5244', '-1', true)).toBe('http://router.lan:5244/');
	});
});
