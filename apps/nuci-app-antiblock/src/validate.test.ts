// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { device, subnet, source, domainText, managedName } from './validate';
describe('AntiBlock configuration inputs', () => {
	it('validates devices, native subnet prefixes and source argument boundaries', () => {
		for (const v of ['wg0', 'pppoe-wan', 'eth0.10']) expect(device(v)).toBeNull();
		for (const v of ['lo', 'device name', 'abcdefghijklmnop', '../eth0'])
			expect(device(v)).not.toBeNull();
		for (const v of ['198.19.0.0/16', '1.2.3.4/32']) expect(subnet(v)).toBeNull();
		for (const v of ['0.0.0.0/0', '1.2.3.4', '1.2.3.4/33', '999.1.2.3/8'])
			expect(subnet(v)).not.toBeNull();
		for (const v of [
			'/etc/antiblock/domains.txt',
			'https://example.net/list',
			'http://127.0.0.1:8123/list',
		])
			expect(source(v)).toBeNull();
		for (const v of [
			'/',
			'/etc/../shadow',
			'/tmp/dir/',
			'/tmp/my list',
			'https://a:b@example.net/list',
			'javascript:alert(1)',
		])
			expect(source(v)).not.toBeNull();
	});
	it('restricts editable names and enforces the managed ASCII domain-file format', () => {
		expect(managedName('/etc/antiblock/custom.txt')).toBe('custom.txt');
		for (const v of ['/etc/antiblock/../shadow', '/etc/passwd', 'https://example.net/list.txt'])
			expect(managedName(v)).toBeNull();
		expect(domainText('EXAMPLE.NET\n sub.example.net\r\n')).toBeNull();
		for (const v of ['*.example.net', 'a..b', '# comment', 'éxample.net', 'x'.repeat(32769)])
			expect(domainText(v)).not.toBeNull();
	});
});
