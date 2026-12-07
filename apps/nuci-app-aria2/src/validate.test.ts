// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { fields, validate, valueOk, readDht, writeDht, overlapDirs } from './validate';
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
