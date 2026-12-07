// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { flagOpt, listStr, splitTokens, strOpt, validPort, validSectionName } from './unbound';

describe('unbound helpers', () => {
	it('reads scalar, flag, and list UCI values', () => {
		const sec = {
			'.name': 'ub_main',
			'.type': 'unbound',
			'.anonymous': false,
			enabled: '1',
			listen_port: '5354',
			iface_trig: ['lan', 'wan'],
		};
		expect(flagOpt(sec, 'enabled', false)).toBe(true);
		expect(strOpt(sec, 'listen_port', '53')).toBe('5354');
		expect(listStr(sec, 'iface_trig')).toBe('lan wan');
	});

	it('splits whitespace/comma tokens and validates names/ports', () => {
		expect(splitTokens('1.1.1.1, 8.8.8.8  9.9.9.9')).toEqual(['1.1.1.1', '8.8.8.8', '9.9.9.9']);
		expect(validSectionName('fwd_custom1')).toBe(true);
		expect(validSectionName('bad-name!')).toBe(false);
		expect(validPort('5354')).toBe(true);
		expect(validPort('0')).toBe(false);
	});
});
