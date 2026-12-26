// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import en from './en.json';
import {
	check,
	fields,
	overlapDirs,
	readDht,
	readHeaders,
	validate,
	valueOk,
	writeDht,
	writeHeaders,
} from './validate';
describe('Aria2 independent settings model', () => {
	it('separates configuration directories so native permission resets cannot affect other instances', () => {
		expect(overlapDirs('/var/etc/aria2/', '/var//etc/aria2')).toBe(true);
		expect(overlapDirs('/var/etc/aria2', '/var/etc/aria2/child')).toBe(true);
		expect(overlapDirs('/var/etc/aria2-main', '/var/etc/aria2-worker')).toBe(false);
	});
	it('rejects invalid limits, line injection and missing RPC credentials before staging', () => {
		expect(
			validate('main', { enabled: '1', dir: '/tmp/downloads', rpc_auth_method: 'token' }),
		).toEqual({ key: 'aria2.required_secret' });
		expect(validate('../main', {})).toEqual({ key: 'aria2.invalid_name' });
		expect(
			validate('main', {
				enabled: '1',
				dir: '/tmp/downloads',
				rpc_auth_method: 'token',
				rpc_secret: 'local-fixture',
			}),
		).toBe(null);
		const field = (key: string) => fields.find((f) => f.key === key)!;
		expect(valueOk(field('rpc_listen_port'), '80')).toBe(false);
		expect(valueOk(field('config_dir'), '/')).toBe(false);
		expect(valueOk(field('config_dir'), '/etc/config')).toBe(false);
		expect(valueOk(field('log'), '/etc/shadow')).toBe(false);
		expect(valueOk(field('max_connection_per_server'), '17')).toBe(false);
		expect(valueOk(field('listen_port'), '6881-6999,7100')).toBe(true);
		expect(valueOk(field('user_agent'), 'agent\nconfig=injected')).toBe(false);
		expect(valueOk(field('extra_settings'), ['rpc-listen-all=false'])).toBe(true);
		expect(valueOk(field('bt_tracker'), ['https://tracker.example.net/announce'])).toBe(true);
	});
	it('names what is wrong with a value', () => {
		const messages: Record<string, string> = en;
		for (const f of fields.filter((f) => f.kind !== 'enum')) {
			const message = check(f)('\n');
			expect(message, f.key).toBeTruthy();
			expect(messages[message!], f.key).toBeTruthy();
			if (f.kind !== 'list') expect(check(f)(''), f.key).toBeNull();
		}
	});
	it('moves headers where the init script does not quote them, and back', () => {
		const saved = writeHeaders({
			header: ['X-One: 1', 'Cookie: a=b'],
			extra_settings: ['rpc-listen-all=false'],
		});
		expect(saved.header).toEqual([]);
		expect(saved.extra_settings).toEqual([
			'rpc-listen-all=false',
			'header=X-One: 1',
			'header=Cookie: a=b',
		]);
		expect(readHeaders([], saved.extra_settings as string[])).toEqual([
			['X-One: 1', 'Cookie: a=b'],
			['rpc-listen-all=false'],
		]);
		// The stock file has empty entries; entries of the native list are taken over.
		expect(readHeaders(['', 'X-Old: 1'], [''])).toEqual([['X-Old: 1'], []]);
	});
	it('refuses text that the init script would change', () => {
		const at = (key: string) => fields.find((f) => f.key === key)!;
		for (const bad of [
			'-e x\\nenable-rpc=false',
			'-n',
			'a  b',
			' a',
			'a ',
			'/e*',
			'a?',
			'[ab]',
		])
			for (const key of ['user_agent', 'rpc_secret', 'rpc_passwd'])
				expect(check(at(key))(bad), `${key} ${bad}`).toBe('aria2.err_text');
		expect(check(at('dir'))('/mnt/*')).toBe('aria2.err_path');
		expect(check(at('user_agent'))('Mozilla/5.0 (X11; Linux)')).toBeNull();
		expect(check(at('all_proxy'))('http://[2001:db8::1]:3128')).toBeNull();
	});
	it('preserves effective legacy DHT overrides and emits explicit false flags without duplicates', () => {
		const scalar = { enable_dht: 'true', enable_dht6: '' };
		const other = readDht(scalar, [
			'rpc-listen-all=false',
			'enable-dht=true',
			'enable-dht=false',
		]);
		expect(scalar.enable_dht).toBe('false');
		expect(other).toEqual(['rpc-listen-all=false']);
		const next = writeDht({ ...scalar, extra_settings: other });
		expect(next.extra_settings).toEqual(['rpc-listen-all=false', 'enable-dht=false']);
		expect(writeDht({ ...next, enable_dht: 'true' }).extra_settings).toEqual([
			'rpc-listen-all=false',
		]);
		expect(writeDht({ ...next, enable_dht6: 'false' }).extra_settings).toEqual([
			'rpc-listen-all=false',
			'enable-dht=false',
			'enable-dht6=false',
		]);
		expect(other).toEqual(['rpc-listen-all=false']);
	});
});
