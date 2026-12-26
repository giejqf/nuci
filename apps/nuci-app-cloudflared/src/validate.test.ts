// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate } from './validate';
test('valid native settings and bounded local metrics', () => {
	for (const [k, v] of [
		['ip', '::1'],
		['metrics', '127.0.0.1:20241'],
		['duration', '1m30s'],
		['interfaces', 'wan wan6'],
		['path', '/etc/cloudflared/config.yml'],
		['credential', '/root/.cloudflared/cert.pem'],
		['protocol', 'http2'],
		['secret', 'YWJjZA=='],
	])
		expect(validate({ kind: k! }, v!)).toBeNull();
});
test('reject command syntax, invalid addresses and unsafe paths', () => {
	for (const [k, v] of [
		['ip', '999.1.1.1'],
		['metrics', '0.0.0.0:20241'],
		['metrics', 'localhost:65536'],
		['path', '/etc/../shadow'],
		['path', '/root/.cloudflared/cert.pem'],
		['credential', '/root/secret'],
		['credential', '/root/.cloudflared/../secret'],
		['protocol', 'udp'],
		['secret', 'x\ny'],
		['tag', 'site'],
		['int', '101'],
	])
		expect(validate({ kind: k! }, v!)).not.toBeNull();
});
