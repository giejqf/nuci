// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { flagOpt, isEnabled, statusUrl, strOpt, validPort } from './udpxy';

describe('udpxy helpers', () => {
	it('interprets inverted disabled flag and option defaults', () => {
		const enabledSec = {
			'.name': 'cfg01',
			'.type': 'udpxy',
			'.anonymous': true,
			disabled: '0',
			respawn: '1',
			port: '4023',
		};
		const disabledSec = {
			'.name': 'cfg02',
			'.type': 'udpxy',
			'.anonymous': true,
			disabled: '1',
		};
		expect(isEnabled(enabledSec)).toBe(true);
		expect(isEnabled(disabledSec)).toBe(false);
		expect(flagOpt(enabledSec, 'respawn', false)).toBe(true);
		expect(strOpt(enabledSec, 'port', '4022')).toBe('4023');
	});

	it('validates port numbers', () => {
		expect(validPort('')).toBe(true);
		expect(validPort('4022')).toBe(true);
		expect(validPort('0')).toBe(false);
		expect(validPort('70000')).toBe(false);
		expect(validPort('abc')).toBe(false);
	});

	it('formats status URLs for IPv4 and IPv6 hosts', () => {
		expect(statusUrl('192.168.1.1', '4022')).toBe('http://192.168.1.1:4022/status');
		expect(statusUrl('::1', '')).toBe('http://[::1]:4022/status');
	});
});
