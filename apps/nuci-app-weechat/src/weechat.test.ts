// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	certName,
	certNames,
	listenerProblem,
	nicks,
	password,
	path,
	plain,
	relayAddress,
	serverAddress,
	serverName,
} from './weechat';

describe('weechat relay', () => {
	it('allows one listener with TLS and one without', () => {
		expect(listenerProblem([{ port: '9000', tls: false }])).toBeNull();
		expect(
			listenerProblem([
				{ port: '9000', tls: false },
				{ port: '9001', tls: true },
			]),
		).toBeNull();
		expect(
			listenerProblem([
				{ port: '9000', tls: false },
				{ port: '09000', tls: true },
			]),
		).toBe('app.weechat.err.port_used');
		expect(
			listenerProblem([
				{ port: '9000', tls: true },
				{ port: '9001', tls: true },
			]),
		).toBe('app.weechat.err.listeners');
	});

	it('checks addresses and paths like the init script', () => {
		for (const v of ['', '127.0.0.1', '::1', 'fd00::1']) expect(relayAddress(v)).toBeNull();
		expect(relayAddress('router.lan')).not.toBeNull();
		expect(path()('/etc/ssl/relay.pem')).toBeNull();
		for (const v of ['relay.pem', '/etc/../x', '/etc/.', '/etc/${x}'])
			expect(path()(v)).toBe('app.weechat.err.path');
		expect(path()('/etc/100%.pem')).toBeNull();
		expect(path(true)('/mnt/logs/%Y')).toBe('app.weechat.err.path');
	});

	it('checks the names of a certificate', () => {
		expect(certName('router.lan')).toBeNull();
		expect(certName('router/CN=x')).toBe('app.weechat.err.name');
		expect(certNames('router.lan, 192.168.1.1,fd00::1')).toBeNull();
		expect(certNames('router.lan,bad name')).toBe('app.weechat.err.names');
	});
});

describe('weechat IRC servers', () => {
	it('refuses what stops the service', () => {
		expect(serverName('libera')).toBeNull();
		expect(serverName('cfg0a1b2c')).toBe('app.weechat.err.server_name');
		expect(serverAddress('irc.libera.chat')).toBeNull();
		expect(serverAddress('2001:db8::1')).toBeNull();
		expect(serverAddress('')).toBe('validate.required');
		expect(serverAddress('irc.a.net irc.b.net')).toBe('validate.hostname');
		expect(plain('#openwrt,#openwrt-devel')).toBeNull();
		expect(plain('${env:HOME}')).toBe('app.weechat.err.expression');
		expect(nicks('nuci,nuci_')).toBeNull();
		expect(nicks('nuci, nuci_')).toBe('app.weechat.err.nicks');
	});

	it('asks for a password only with authentication', () => {
		expect(password('none')('')).toBeNull();
		expect(password('sasl_plain')(' ')).toBe('validate.required');
		expect(password('nickserv')('a$nick')).toBe('app.weechat.err.nickserv');
		expect(password('sasl_plain')('a$nick')).toBeNull();
	});
});
