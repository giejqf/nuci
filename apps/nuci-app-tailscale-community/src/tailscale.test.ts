// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { formatBytes, parseCidrRoutes, validateUdpPort } from './tailscale';

describe('tailscale helpers', () => {
	it('parses and validates CIDR subnet routes', () => {
		expect(parseCidrRoutes('192.168.1.0/24, 10.0.0.0/8')).toEqual({
			routes: ['192.168.1.0/24', '10.0.0.0/8'],
			invalid: [],
		});
		expect(parseCidrRoutes('192.168.1.0/24 badroute')).toEqual({
			routes: ['192.168.1.0/24'],
			invalid: ['badroute'],
		});
	});

	it('validates UDP port and formats traffic counters', () => {
		expect(validateUdpPort('41641')).toBe(true);
		expect(validateUdpPort('0')).toBe(true);
		expect(validateUdpPort('70000')).toBe(false);
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(1536)).toBe('1.5 KiB');
	});
});
