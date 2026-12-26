// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { comment, connbytes, ports, portsFor, speed } from './validate';

describe('qos validation', () => {
	it('accepts empty or positive bandwidths', () => {
		for (const v of ['', '1', '128', '1000000']) expect(speed(v)).toBeNull();
		for (const v of ['0', '-5', '1.5', '10M', ' 5']) expect(speed(v)).toBe('qos.err_speed');
	});

	it('accepts port lists with ranges within the multiport limit', () => {
		for (const v of ['', '22', '22,53', '5000-6000,51820']) expect(ports(v)).toBeNull();
		for (const v of ['0', '65536', '22,', '22, 53', '6000-5000', '22;id'])
			expect(ports(v)).toBe('qos.err_ports');
		expect(ports(Array.from({ length: 15 }, (_, i) => i + 1).join(','))).toBeNull();
		expect(ports(Array.from({ length: 16 }, (_, i) => i + 1).join(','))).toBe(
			'qos.err_ports_many',
		);
		expect(ports('1-2,3-4,5-6,7-8,9-10,11-12,13-14,15-16')).toBe('qos.err_ports_many');
	});

	it('refuses ports with protocols that have none', () => {
		for (const proto of ['', 'tcp', 'udp', 'UDP']) expect(portsFor(proto)('53')).toBeNull();
		expect(portsFor('icmp')('')).toBeNull();
		expect(portsFor('icmp')('53')).toBe('qos.err_ports_proto');
	});

	it('accepts a byte count or range', () => {
		for (const v of ['', '0', '500000', '0-1000000']) expect(connbytes(v)).toBeNull();
		for (const v of ['-1', '10-5', '1k', '0:10']) expect(connbytes(v)).toBe('qos.err_bytes');
	});

	it('keeps shell quoting intact in comments', () => {
		for (const v of ['', 'ftp, smtp, http(s)', 'Büro "2"']) expect(comment(v)).toBeNull();
		for (const v of ["it's", 'a\\b', 'a\nb', 'x'.repeat(201)])
			expect(comment(v)).toBe('qos.err_comment');
	});
});
