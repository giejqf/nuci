// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { isManagedCertPath, validPort, validSectionName } from './weechat';

describe('weechat helpers', () => {
	it('validates managed TLS certificate paths', () => {
		expect(isManagedCertPath('')).toBe(true);
		expect(isManagedCertPath('/etc/weechat/tls/relay.pem')).toBe(true);
		expect(isManagedCertPath('/etc/weechat/tls/../evil.pem')).toBe(false);
		expect(isManagedCertPath('/etc/passwd')).toBe(false);
	});

	it('validates server names and ports', () => {
		expect(validSectionName('libera')).toBe(true);
		expect(validSectionName('bad-name!')).toBe(false);
		expect(validPort('9000')).toBe(true);
		expect(validPort('0')).toBe(false);
	});
});
