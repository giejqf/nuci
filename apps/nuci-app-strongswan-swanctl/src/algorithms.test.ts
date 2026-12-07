// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	algLabel,
	isAeadAlg,
	isInsecureAlg,
	parseCsvList,
	validateDuration,
	validateSectionName,
} from './algorithms';

describe('strongswan algorithm and validation helpers', () => {
	it('classifies AEAD and insecure algorithms', () => {
		expect(isAeadAlg('aes256gcm128')).toBe(true);
		expect(isAeadAlg('aes256')).toBe(false);
		expect(isInsecureAlg('3des')).toBe(true);
		expect(isInsecureAlg('aes256gcm128')).toBe(false);
		expect(algLabel('sha1')).toBe('sha1*');
		expect(algLabel('sha512')).toBe('sha512');
	});

	it('validates swanctl durations and 15-char unique section names', () => {
		expect(validateDuration('')).toBe(true);
		expect(validateDuration('30s')).toBe(true);
		expect(validateDuration('12h')).toBe(true);
		expect(validateDuration('30')).toBe(false);
		expect(validateSectionName('hq_ike', ['other'])).toBeNull();
		expect(validateSectionName('hq_ike', ['hq_ike'])).toBe('duplicate');
		expect(validateSectionName('toolongsectionname', [])).toBe('invalid');
		expect(parseCsvList('192.168.1.0/24, 10.0.0.0/24')).toEqual([
			'192.168.1.0/24',
			'10.0.0.0/24',
		]);
	});
});
