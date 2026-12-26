// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import type { UciSection } from '@nuci/app-sdk';
import * as x from './xfrpc';

const section = (type: string, values: Record<string, string>): UciSection => ({
	'.name': 'p',
	'.type': type,
	'.anonymous': false,
	'.index': 0,
	...values,
});

describe('xfrpc settings', () => {
	it('accepts section names only', () => {
		expect(x.proxyName('ssh01')).toBeNull();
		for (const v of ['', 'bad-name!', 'a'.repeat(49)])
			expect(x.proxyName(v)).toBe('app.xfrpc.invalid_name');
	});
	it('accepts whole hours, which is all the daemon starts with', () => {
		for (const v of ['', '0', '23']) expect(x.hour(v)).toBeNull();
		for (const v of ['24', '8:30', '-1']) expect(x.hour(v)).toBe('app.xfrpc.invalid_hour');
	});
	it('checks hosts and domains', () => {
		expect(x.host('192.168.1.2')).toBeNull();
		expect(x.host('nas.lan')).toBeNull();
		expect(x.host('a b')).toBe('app.xfrpc.invalid_host');
		expect(x.domainList('a.example.org, b.example.org')).toBeNull();
		expect(x.domainList('a.example.org,')).toBe('app.xfrpc.invalid_domain');
		expect(x.subdomain('home')).toBeNull();
		expect(x.subdomain('home.x')).toBe('app.xfrpc.invalid_subdomain');
	});
	it('reads booleans as the init script does', () => {
		expect([undefined, '0', '1', 'on'].map((v) => x.isOn(v))).toEqual([
			true,
			false,
			true,
			true,
		]);
		expect(x.isOn(undefined, false)).toBe(false);
	});
	it('shows both ends of a proxy', () => {
		const tcp = section('tcp', { local_port: '22', remote_port: '6010' });
		expect([x.localEnd(tcp), x.remoteEnd(tcp)]).toEqual(['127.0.0.1:22', '6010']);
		const web = section('http', { custom_domains: 'a.example.org', subdomain: 'home' });
		expect(x.remoteEnd(web)).toBe('a.example.org, home');
		expect(x.localEnd(section('tcp', { local_ip: 'fd00::1', local_port: '80' }))).toBe(
			'[fd00::1]:80',
		);
		expect(x.localEnd(section('socks5', { remote_port: '6011' }))).toBe('—');
	});
	it('offers only what the init script reads for a type', () => {
		expect(x.OPTIONS.iod).not.toContain('start_time');
		expect(x.OPTIONS.socks5).not.toContain('local_ip');
	});
});
