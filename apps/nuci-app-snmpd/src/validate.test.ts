// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { buildAgentAddress, parseAgentAddress, validatePassphrase, validatePort } from './validate';

describe('snmpd helpers and validators', () => {
	it('parses and builds agentaddress strings', () => {
		expect(parseAgentAddress('UDP:161,UDP6:161')).toEqual({
			protocol: 'ipv4/ipv6',
			port: '161',
		});
		expect(parseAgentAddress('UDP:1161')).toEqual({ protocol: 'ipv4', port: '1161' });
		expect(parseAgentAddress('UDP6:2161')).toEqual({ protocol: 'ipv6', port: '2161' });

		expect(buildAgentAddress('ipv4/ipv6', '161')).toBe('UDP:161,UDP6:161');
		expect(buildAgentAddress('ipv4', '1161')).toBe('UDP:1161');
		expect(buildAgentAddress('ipv6', '161')).toBe('UDP6:161');
	});

	it('validates SNMP ports and v3 passphrases', () => {
		expect(validatePort('161')).toBeNull();
		expect(validatePort('0')).toBe('app.snmpd.err.port');
		expect(validatePort('70000')).toBe('app.snmpd.err.port');

		expect(validatePassphrase('secret12', true)).toBeNull();
		expect(validatePassphrase('short', true)).toBe('app.snmpd.err.passLen');
		expect(validatePassphrase('', false)).toBeNull();
	});
});
