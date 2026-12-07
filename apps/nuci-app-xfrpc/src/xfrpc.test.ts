// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { validPort, validProxyName } from './xfrpc';

describe('xfrpc helpers', () => {
	it('validates proxy section names and rejects reserved common name', () => {
		expect(validProxyName('ssh01')).toBe(true);
		expect(validProxyName('common')).toBe(false);
		expect(validProxyName('bad-name!')).toBe(false);
	});

	it('validates port numbers including 0 for auto-assigned remote port', () => {
		expect(validPort('7000')).toBe(true);
		expect(validPort('0')).toBe(true);
		expect(validPort('70000')).toBe(false);
		expect(validPort('abc')).toBe(false);
	});
});
