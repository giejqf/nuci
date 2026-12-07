// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { fields, argumentsList, lines, validate } from './validate';
const field = (key: string) => fields.find((f) => f.key === key)!;
test('mail fields validate structured paths, endpoints and literal list values', () => {
	for (const [key, value] of [
		['port', '2525'],
		['smarthost', '[::1]:587'],
		['server_tls_verify', '<default>'],
		['spool_dir', '/mnt/mail data/spool'],
		['filter', 'exit:0'],
		['smtp_client_interface', '127.0.0.1'],
	])
		expect(validate(field(key!), value!)).toBeNull();
	for (const [key, value] of [
		['port', '0'],
		['port', '65536'],
		['smarthost', 'user:password@host:25'],
		['server_auth', '/tmp/../shadow'],
		['spool_dir', '/etc'],
		['filter', 'exec:rm'],
		['smtp_client_interface', '999.1.1.1'],
	])
		expect(validate(field(key!), value!)).toBe('email.invalid');
	expect(argumentsList('--verbose --port 2525')).toEqual(['--verbose', '--port', '2525']);
	expect(argumentsList(['--spool-dir', '/mnt/mail data'])).toEqual([
		'--spool-dir',
		'/mnt/mail data',
	]);
	expect(lines('exit:0')).toEqual(['exit:0']);
});
test('frontend and ucode expose the same 33 native fields', () => {
	const source = readFileSync(
			new URL('../rpcd/lib/nuci/app/email-fields.uc', import.meta.url),
			'utf8',
		),
		match = source.match(/const fields=(.*);\n/)!;
	expect(JSON.parse(match[1]!)).toEqual(fields);
	expect(fields).toHaveLength(33);
	expect(new Set(fields.map((f) => f.key)).size).toBe(33);
});
