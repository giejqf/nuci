// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	absPath,
	device,
	keepalive,
	netMask,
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
});
