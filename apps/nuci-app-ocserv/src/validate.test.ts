// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	domainOk,
	groupOk,
	ipOk,
	ipv4Ok,
	ipv6CidrOk,
	isCryptHash,
	passwordInputOk,
	pathOk,
	portOk,
	routeMaskOk,
	uintOk,
	usernameOk,
} from './validate';

describe('ocserv validators', () => {
	it('validates ports, integers, IPv4/IPv6, domains and paths', () => {
		expect(portOk('4443')).toBe(true);
		expect(portOk('0')).toBe(false);
		expect(portOk('70000')).toBe(false);
		expect(portOk('', true)).toBe(true);
		expect(portOk('', false)).toBe(false);

		expect(uintOk('120')).toBe(true);
		expect(uintOk('-1')).toBe(false);
		expect(ipv4Ok('192.168.100.1', false)).toBe(true);
		expect(ipv4Ok('256.0.0.1', false)).toBe(false);
		expect(ipv6CidrOk('fd00:100::/64', false)).toBe(true);
		expect(ipv6CidrOk('fd00:100::/129', false)).toBe(false);
		expect(ipOk('8.8.8.8')).toBe(true);
		expect(ipOk('2001:4860:4860::8888')).toBe(true);
		expect(ipOk('not-an-ip')).toBe(false);
		expect(routeMaskOk('255.255.255.0')).toBe(true);
		expect(routeMaskOk('64')).toBe(true);
		expect(routeMaskOk('200')).toBe(false);
		expect(domainOk('vpn.example.org')).toBe(true);
		expect(domainOk('bad host')).toBe(false);
		expect(pathOk('/etc/ocserv/server-cert.pem')).toBe(true);
		expect(pathOk('/etc/ocserv/../shadow')).toBe(false);
	});

	it('validates users, groups, passwords and crypt hashes', () => {
		expect(usernameOk('alice_1')).toBe(true);
		expect(usernameOk('bad user')).toBe(false);
		expect(groupOk('*')).toBe(true);
		expect(groupOk('staff')).toBe(true);
		expect(groupOk('bad:group')).toBe(false);
		expect(passwordInputOk('s3cr3t!')).toBe(true);
		expect(passwordInputOk('bad\npass')).toBe(false);
		expect(isCryptHash('$6$salt$hash')).toBe(true);
		expect(isCryptHash('plaintext')).toBe(false);
	});
});
