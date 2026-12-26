// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	agentAddress,
	authTypes,
	buildAgentAddress,
	logFile,
	maskCommunity,
	oid,
	parseAgentAddress,
	passphrase,
	source,
	withStored,
	word,
} from './validate';

describe('snmpd listening addresses', () => {
	it('reads and writes the simple forms', () => {
		expect(parseAgentAddress('UDP:161,UDP6:161')).toEqual({ listen: 'both', port: '161' });
		expect(parseAgentAddress('udp:1161')).toEqual({ listen: 'ipv4', port: '1161' });
		expect(parseAgentAddress('UDP6:2161')).toEqual({ listen: 'ipv6', port: '2161' });
		expect(buildAgentAddress('both', '161')).toBe('UDP:161,UDP6:161');
		expect(buildAgentAddress('ipv4', '1161')).toBe('UDP:1161');
		expect(buildAgentAddress('ipv6', '161')).toBe('UDP6:161');
	});

	it('keeps addresses it cannot express as custom ones', () => {
		for (const raw of [
			'UDP:192.168.1.1:161',
			'UDP:161,UDP6:1161',
			'UDP:127.0.0.1:161,UDP6:[fd00::1]:161',
		]) {
			expect(parseAgentAddress(raw).listen).toBe('custom');
			expect(agentAddress(raw)).toBeNull();
		}
		for (const raw of [
			'',
			'TCP:161',
			'UDP:70000',
			'UDP:300.1.1.1:161',
			'UDP:161 rocommunity x',
		])
			expect(agentAddress(raw)).toBe('app.snmpd.err.agent');
	});
});

describe('snmpd.conf values', () => {
	it('refuses what would change the meaning of a line', () => {
		expect(word('monitoring-ro')).toBeNull();
		for (const v of ['two words', 'a#b', 'a"b', "a'b", 'a\\b', 'a\nb'])
			expect(word(v)).toBe('app.snmpd.err.word');
		expect(oid('.1.3.6.1.2.1.1')).toBeNull();
		expect(oid('SNMPv2-MIB::system')).toBeNull();
		expect(oid('1.3 rwcommunity x')).toBe('app.snmpd.err.oid');
		for (const v of ['default', 'nms.example.com', '192.168.1.0/24', '2001:db8::/32'])
			expect(source(v)).toBeNull();
		expect(source('192.168.1.0/33')).toBe('app.snmpd.err.source');
		expect(logFile('/var/log/snmpd.log')).toBeNull();
		expect(logFile('/var/log/')).toBe('app.snmpd.err.path');
		expect(logFile('snmpd.log')).toBe('app.snmpd.err.path');
	});

	it('takes the passphrases the daemon can read', () => {
		expect(passphrase('pass word12$x')).toBeNull();
		expect(passphrase('short')).toBe('app.snmpd.err.pass_length');
		expect(passphrase('')).toBe('app.snmpd.err.pass_length');
		expect(passphrase('quote"inside')).toBe('app.snmpd.err.pass_chars');
		expect(passphrase('back\\slash12')).toBe('app.snmpd.err.pass_chars');
	});

	it('hides communities except the well-known ones', () => {
		expect(maskCommunity('public')).toBe('public');
		expect(maskCommunity('s3cret')).not.toContain('s3cret');
	});

	it('offers what the build supports and keeps a stored value', () => {
		expect(authTypes(false)).toEqual(['MD5']);
		expect(withStored(authTypes(false), 'SHA').map((o) => o.value)).toEqual(['MD5', 'SHA']);
	});
});
