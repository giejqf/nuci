// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { bindTo, clientOption, command, credential, terminalTarget } from './ttyd';

const http = { protocol: 'http:', hostname: '192.168.1.1' };
const https = { protocol: 'https:', hostname: 'router.lan' };

describe('ttyd', () => {
	it('finds the address of a terminal', () => {
		expect(terminalTarget(http, {})).toEqual({ url: 'http://192.168.1.1:7681', embed: true });
		expect(terminalTarget(https, { port: '7682', ssl: true })).toEqual({
			url: 'https://router.lan:7682',
			embed: true,
		});
		expect(terminalTarget(https, { port: '0', override: 'https://term.example.com' })).toEqual({
			url: 'https://term.example.com',
			embed: true,
		});
	});

	it('says why there is none, and never opens a script address', () => {
		expect(terminalTarget(http, { port: '0' }).reason).toBe('random_port');
		expect(terminalTarget(http, { interface: '/var/run/ttyd.sock' }).reason).toBe('socket');
		expect(terminalTarget(http, { override: 'javascript:alert(1)' })).toEqual({
			embed: false,
			reason: 'invalid_url',
		});
	});

	it('does not embed plain HTTP into an HTTPS page', () => {
		expect(terminalTarget(https, {})).toEqual({
			url: 'http://router.lan:7681',
			embed: false,
			reason: 'mixed',
		});
	});

	it('refuses a command that ttyd takes for its own options (tried with ttyd 1.7.7)', () => {
		for (const v of ['/bin/login -p', '/usr/bin/top -b', 'htop -t', 'top -Sd'])
			expect(command(v), v).toBe('app.ttyd.command_open');
		for (const v of [
			'/bin/login',
			'/usr/bin/top -b -n 1',
			'-- /bin/login -p',
			'top -bd',
			'sh -l',
		])
			expect(command(v), v).toBeNull();
	});

	it('refuses what the init script would split into several arguments', () => {
		for (const v of ['@lan', 'br-lan', 'lo', '/var/run/ttyd.sock', ''])
			expect(bindTo(v), v).toBeNull();
		for (const v of ['br lan', '@', 'lan;x', '/var/run/a b'])
			expect(bindTo(v), v).toBe('app.ttyd.interface_invalid');
		expect(credential('admin:s3cret:x')).toBeNull();
		for (const v of ['admin', 'admin:', ':x', 'admin:two words'])
			expect(credential(v), v).toBe('app.ttyd.credential_invalid');
		expect(clientOption('theme={"background":"#000"}')).toBeNull();
		expect(clientOption('fontSize')).toBe('app.ttyd.client_option_invalid');
	});
});
