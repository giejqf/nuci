// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { fileRoles } from './api';
import en from './en.json';
import {
	connection,
	fields,
	FLAGS,
	hints,
	isPrivate,
	modes,
	required,
	sectionName,
	shown,
	tabsOf,
	validate,
	VALUES,
} from './validate';

const field = (key: string) => fields.find((f) => f.key === key)!;
const reader = (values: Record<string, unknown>) => (o: string) => values[o];
const uc = (name: string) =>
	readFileSync(new URL(`../rpcd/lib/nuci/app/${name}.uc`, import.meta.url), 'utf8');

test('mail fields accept what the router accepts', () => {
	for (const [key, value] of [
		['port', '2525'],
		['smarthost', '[::1]:587'],
		['smarthost', 'mail.example.net:587'],
		['server_tls_verify', '<default>'],
		['spool_dir', '/mnt/mail data/spool'],
		['filter', 'exit:0'],
		['smtp_client_interface', '127.0.0.1'],
		['extra_cmdline', '--idle-timeout=60'],
		['extra_cmdline', '--client-tls-verify-name'],
		['extra_cmdline', 'localhost'],
		['extra_cmdline', '--verbose'],
	])
		expect(validate(field(key!), value!), value).toBeNull();
	for (const [key, value] of [
		['port', '0'],
		['port', '65536'],
		['smarthost', 'user:password@host:25'],
		['smarthost', 'mail.example.net'],
		['server_auth', '/tmp/../shadow'],
		['server_auth', '/etc/mail.auth\n/etc/shadow'],
		['spool_dir', '/etc'],
		['filter', 'exec:rm'],
		['smtp_client_interface', '999.1.1.1'],
		['extra_cmdline', '--user=root'],
		['extra_cmdline', '--verbose=1'],
		['extra_cmdline', '-u'],
		['extra_cmdline', 'a\nb'],
	])
		expect(validate(field(key!), value!), value).not.toBeNull();
	expect(sectionName('office_1')).toBeNull();
	expect(sectionName('a b')).not.toBeNull();
});

test('frontend and ucode agree on the fields and on the arguments passed on', () => {
	const native = JSON.parse(/const fields=(.*);\n/.exec(uc('email-fields'))![1]!);
	expect(native).toEqual(fields.map(({ key, kind }) => ({ key, kind })));
	expect(new Set(fields.map((f) => f.key)).size).toBe(33);

	const spec = uc('email-spec');
	const names = (text: string) => [...text.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]!);
	const flags = names(/const BOOLS=\[(.*)\];/.exec(spec)![1]!);
	const values = [.../const VALUES=\{(.*)\};/.exec(spec)![1]!.matchAll(/'([a-z-]+)':/g)].map(
		(m) => m[1]!,
	);
	expect(FLAGS.slice(4)).toEqual(flags);
	expect(VALUES.slice(2)).toEqual(values);
	for (const name of [...FLAGS.slice(0, 4), ...VALUES.slice(0, 2)])
		expect(spec).toContain(`'${name}'`);
});

test('an instance shows what its mode and switches use', () => {
	const keys = (values: Record<string, unknown>) =>
		fields.filter((f) => shown(f, reader(values))).map((f) => f.key);
	expect(keys({ mode: 'cmdline' })).toEqual(['mode', 'enabled', 'extra_cmdline']);
	expect(tabsOf('cmdline')).toEqual(['main', 'advanced']);
	for (const mode of modes)
		for (const f of fields.filter((f) => ['mode', 'enabled', 'extra_cmdline'].includes(f.key)))
			expect(tabsOf(mode)).toContain(f.group);

	const server = keys({ mode: 'server' });
	expect(server).not.toContain('smarthost');
	expect(server).not.toContain('server_tls_key');
	expect(server).not.toContain('pop_auth');
	expect(server).not.toContain('dnsbl');
	expect(keys({ remote_clients: '1' })).toContain('dnsbl');
	expect(keys({ server_tls: '1' })).toContain('server_tls_required');
	// Still in effect, so still there to be removed.
	expect(keys({ server_tls_key: '/etc/mail.key' })).toContain('server_tls_key');
	expect(keys({ mode: 'client' })).toContain('smarthost');

	expect(required(field('smarthost'), reader({ mode: 'proxy' }))).toBe(true);
	expect(required(field('smarthost'), reader({ mode: 'server' }))).toBe(false);
	expect(required(field('server_tls_certificate'), reader({ server_tls: '1' }))).toBe(true);
	expect(required(field('pop_auth'), reader({ pop: '1' }))).toBe(true);
	expect(required(field('domain'), reader({}))).toBe(false);
});

test('connections, private files and texts', () => {
	expect(connection(reader({}))).toBe('25');
	expect(connection(reader({ mode: 'proxy', port: '2525', smarthost: 'a:25' }))).toBe(
		'2525 → a:25',
	);
	expect(connection(reader({ mode: 'client', smarthost: 'a:25' }))).toBe('→ a:25');
	expect(connection(reader({ mode: 'cmdline' }))).toBe('—');
	expect(fileRoles.filter(isPrivate)).toEqual([
		'server_auth',
		'client_auth',
		'pop_auth',
		'server_tls_key',
		'client_tls_key',
	]);
	for (const key of [
		...fields.map((f) => `field.${f.key}`),
		...Object.values(hints),
		...modes.flatMap((m) => [`mode.${m}`, `mode_long.${m}`]),
		...tabsOf('proxy').map((id) => `group.${id}`),
		...['text', 'path', 'directory', 'endpoint', 'program', 'argument'].map(
			(k) => `invalid.${k}`,
		),
	])
		expect(en, key).toHaveProperty([`email.${key}`]);
	expect(fields.every((f) => validate(f, f.placeholder ?? '') === null)).toBe(true);
});
