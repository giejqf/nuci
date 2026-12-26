// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import en from './en.json';
import {
	endpoint,
	isEnabled,
	newInstance,
	roleChange,
	roleOf,
	type Get,
	type Role,
} from './instance';
import {
	absPath,
	device,
	fileContent,
	fileName,
	httpProxy,
	instanceName,
	keepalive,
	keyFileName,
	netMask,
	plainText,
	pushOption,
	remote,
	route,
	tlsAuth,
	unixName,
} from './validate';

describe('openvpn validators', () => {
	it('paths are absolute words without quotes', () => {
		expect(absPath('/etc/openvpn/ca.crt')).toBeNull();
		expect(absPath('')).toBeNull();
		for (const bad of ['ca.crt', '/etc/open vpn/x', '/etc/"x"', "/etc/'x", '/etc/a\\b'])
			expect(absPath(bad), bad).not.toBeNull();
	});

	it('tls-auth takes a path and an optional direction', () => {
		expect(tlsAuth('/etc/openvpn/ta.key 1')).toBeNull();
		expect(tlsAuth('/etc/openvpn/ta.key')).toBeNull();
		expect(tlsAuth('/etc/openvpn/ta.key 2')).not.toBeNull();
		expect(tlsAuth('/etc/openvpn/ta.key 1 x')).not.toBeNull();
	});

	it('remote is host, port and protocol', () => {
		for (const ok of [
			'vpn.example.net',
			'vpn.example.net 1194',
			'10.0.0.1 443 tcp-client',
			'[2001:db8::1] 1194 udp6',
		])
			expect(remote(ok), ok).toBeNull();
		for (const bad of ['', 'a b c d', 'x 0', 'x 70000', 'x 1194 ftp', 'ho"st 1194'])
			expect(remote(bad), bad).not.toBeNull();
	});

	it('server network and routes', () => {
		expect(netMask('10.8.0.0 255.255.255.0')).toBeNull();
		expect(netMask('10.8.0.0/24')).not.toBeNull();
		expect(netMask('10.8.0.0 255.255.255')).not.toBeNull();
		expect(route('192.168.10.0 255.255.255.0')).toBeNull();
		expect(route('192.168.10.0 255.255.255.0 vpn_gateway 10')).toBeNull();
		expect(route('192.168.10.0')).not.toBeNull();
		expect(route('192.168.10.0 255.255.255.0 gw;x')).not.toBeNull();
	});

	it('keepalive, push options, devices and user names', () => {
		expect(keepalive('10 120')).toBeNull();
		expect(keepalive('10')).not.toBeNull();
		expect(pushOption('route 192.168.10.0 255.255.255.0')).toBeNull();
		expect(pushOption('redirect-gateway def1')).toBeNull();
		expect(pushOption('dhcp-option DNS 10.8.0.1')).toBeNull();
		expect(pushOption('route "x')).not.toBeNull();
		expect(pushOption('')).not.toBeNull();
		expect(device('tun')).toBeNull();
		expect(device('tun0')).toBeNull();
		expect(device('/dev/x')).not.toBeNull();
		expect(unixName('nobody')).toBeNull();
		expect(unixName('Root User')).not.toBeNull();
	});

	it('names, file contents and proxies', () => {
		expect(instanceName('office_1')).toBeNull();
		for (const bad of ['', 'bad name', 'a-b', 'x'.repeat(33)])
			expect(instanceName(bad), bad).not.toBeNull();
		expect(fileName('e2e-provider.ovpn')).toBeNull();
		for (const bad of ['../evil.ovpn', 'x.sh', '.hidden.conf', 'a..conf', 'a/b.conf'])
			expect(fileName(bad), bad).not.toBeNull();
		expect(keyFileName('ta.key')).toBeNull();
		expect(keyFileName('ta.pem')).not.toBeNull();
		expect(fileContent('client\n')).toBeNull();
		for (const bad of [' \n', 'a\0b', 'ü'.repeat(24_577)])
			expect(fileContent(bad)).not.toBeNull();
		expect(httpProxy('192.168.1.100 8080')).toBeNull();
		expect(httpProxy('proxy.example.net 3128 /etc/openvpn/proxy.auth basic')).toBeNull();
		for (const bad of ['proxy', 'proxy 0', 'proxy 70000', 'pro"xy 1'])
			expect(httpProxy(bad), bad).not.toBeNull();
		expect(plainText('p ä"ss')).toBeNull();
		expect(plainText('a\nb')).not.toBeNull();
	});
});

describe('openvpn instances', () => {
	const reader =
		(values: Record<string, unknown>): Get =>
		(o) =>
			values[o] as string | undefined;
	const change = (values: Record<string, unknown>, to: Role, config?: string) => {
		const next: Record<string, unknown> = { ...values };
		for (const [o, v] of Object.entries(roleChange(reader(values), to, config)))
			if (v === null) delete next[o];
			else next[o] = v;
		return next;
	};

	it('tells the kind and whether it is enabled in either spelling', () => {
		expect(roleOf(reader({ client: '1', server: '10.8.0.0 255.255.255.0' }))).toBe('client');
		expect(roleOf(reader({ server_bridge: 'nogw' }))).toBe('server');
		expect(roleOf(reader({ config: '/x.ovpn', client: '1' }))).toBe('file');
		expect(roleOf(reader({ dev: 'tun' }))).toBe('custom');
		expect(isEnabled(reader({ enable: '1', enabled: '0' }))).toBe(true);
		expect(isEnabled(reader({}))).toBe(false);
	});

	it('changing the kind swaps the defaults and keeps what the user entered', () => {
		const server = change({ ...newInstance(), dev: 'tun7', remote: ['a 1'] }, 'server');
		expect(server).toMatchObject({ enabled: '0', dev: 'tun7', port: '1194', dh: 'none' });
		expect(server).toMatchObject({ cert: '/etc/openvpn/server.crt', persist_tun: '1' });
		expect(server).not.toHaveProperty('client');
		expect(server).not.toHaveProperty('nobind');
		expect(roleOf(reader(server))).toBe('server');

		const own = change({ ...server, cert: '/etc/openvpn/mine.crt' }, 'client');
		expect(own).toMatchObject({ client: '1', cert: '/etc/openvpn/mine.crt', dev: 'tun7' });
		expect(own).not.toHaveProperty('server');

		const file = change(newInstance(), 'file', '/etc/openvpn/office.ovpn');
		expect(file).toEqual({ enabled: '0', config: '/etc/openvpn/office.ovpn' });
		expect(change(file, 'client')).toEqual(newInstance());
		expect(roleChange(reader(newInstance()), 'client')).toEqual({});
	});

	it('shows where an instance connects', () => {
		expect(endpoint(reader({ config: '/etc/openvpn/a.ovpn' }))).toBe('a.ovpn');
		expect(endpoint(reader({ server: 'x', port: '443', proto: 'tcp-server' }))).toBe(
			'tcp-server 443',
		);
		expect(endpoint(reader({ client: '1', remote: ['a 1', 'b 2'] }))).toBe('a 1, b 2');
		expect(endpoint(reader({ client: '1' }))).toBe('—');
	});

	it('every option that names a file has a label for the warning', () => {
		for (const o of 'ca cert key dh tls_auth tls_crypt tls_crypt_v2 secret pkcs12 crl_verify auth_user_pass extra_certs config'.split(
			' ',
		))
			expect(en).toHaveProperty([`openvpn.${o}`]);
	});
});
