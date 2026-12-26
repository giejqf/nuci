// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { addressList, oneAddress, portList, show, showProto } from './options';

describe('firewall rules', () => {
	it('takes the port lists fw4 takes', () => {
		for (const v of ['', '53', '80 443 8080-8090', '!22', '1000:2000'])
			expect(portList(v), v).toBeNull();
		for (const v of ['0', '80,443', '80 x', '!', '2000-1000'])
			expect(portList(v), v).not.toBeNull();
	});

	it('takes the addresses fw4 takes', () => {
		for (const v of [
			'',
			'192.168.1.5',
			'10.0.0.0/8 !10.1.0.0/16',
			'192.168.0.0/255.255.0.0',
			'192.168.1.10-192.168.1.20',
			'fc00::/6',
			'lan',
		])
			expect(addressList(v), v).toBeNull();
		for (const v of ['1.2.3', '10.0.0.0/33', '10.0.0.1-x', '1.2.3.4,1.2.3.5'])
			expect(addressList(v), v).not.toBeNull();
		expect(oneAddress('! 10.0.0.1')).toBeNull();
	});

	it('shows lists and unset values', () => {
		expect(show(['tcp', 'udp'])).toBe('tcp, udp');
		expect(showProto('tcp udp')).toBe('TCP, UDP');
		expect(showProto('all')).toBe('All');
		expect(show([])).toBe('—');
		expect(show(undefined)).toBe('—');
	});
});
