// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
// Exercise the real pure validators without importing the UI component barrel.
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { listener, path, url, webUrl } from './settings';
describe('OpenList settings', () => {
	it('rejects invalid listener ports and unsafe file paths or URLs', () => {
		for (const v of ['-2', '0', '65536', 'abc']) expect(listener(v)).not.toBeNull();
		for (const v of ['', '-1', '1', '65535']) expect(listener(v)).toBeNull();
		for (const v of ['/', 'relative', '/etc/../shadow', '/etc/x\n'])
			expect(path(v)).not.toBeNull();
		expect(path('/etc/openlist/cert.pem')).toBeNull();
		for (const v of ['javascript:alert(1)', 'http://user:secret@host', 'file:///etc/shadow'])
			expect(url(v)).not.toBeNull();
		expect(url('https://files.example.org/path')).toBeNull();
	});
	it('navigation follows the committed listener and handles IPv6 and disabled ports', () => {
		expect(webUrl('router.lan', '5244', '-1', false)).toBe('http://router.lan:5244/');
		expect(webUrl('[fd00::1]', '5244', '443', true)).toBe('https://[fd00::1]/');
		expect(webUrl('router.lan', '-1', '8443', false)).toBe('https://router.lan:8443/');
		expect(webUrl('router.lan', '-1', '-1', false)).toBeNull();
		expect(webUrl('router.lan', '5244', '-1', true)).toBeNull();
	});
});
