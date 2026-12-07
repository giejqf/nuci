// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { accountBadgeVariant, formatMac, validateNicName } from './softether.js';

describe('softether helpers', () => {
	it('validates virtual adapter names', () => {
		expect(validateNicName('')).toBe('empty');
		expect(validateNicName('   ')).toBe('empty');
		expect(validateNicName('vpn0')).toBeNull();
		expect(validateNicName('corp_nic-1')).toBeNull();
		expect(validateNicName('bad/name')).toBe('invalid');
		expect(validateNicName('bad name')).toBe('invalid');
		expect(validateNicName('a'.repeat(32))).toBe('invalid');
	});

	it('formats SoftEther 12-hex MAC addresses and status badges', () => {
		expect(formatMac('5EB7A79BC828')).toBe('5E:B7:A7:9B:C8:28');
		expect(formatMac('already-custom')).toBe('already-custom');
		expect(accountBadgeVariant('Connected')).toBe('success');
		expect(accountBadgeVariant('Connecting')).toBe('warning');
		expect(accountBadgeVariant('Offline')).toBe('neutral');
	});
});
