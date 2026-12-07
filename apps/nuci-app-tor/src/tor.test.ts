// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { parseLinesOrCsv, validateHsName, validatePortMapping } from './tor';

describe('tor helpers', () => {
	it('validates onion service names and port mappings', () => {
		expect(validateHsName('web_hs', [])).toBeNull();
		expect(validateHsName('web_hs', ['web_hs'])).toBe('duplicate');
		expect(validateHsName('bad-name', [])).toBe('invalid');
		expect(validatePortMapping('80')).toBe(true);
		expect(validatePortMapping('2222;22')).toBe(true);
		expect(validatePortMapping('80;unix:/var/run/nginx.sock')).toBe(true);
		expect(validatePortMapping('not-a-port')).toBe(false);
	});

	it('splits include paths and port lists', () => {
		expect(parseLinesOrCsv('/var/run/tor/torrc_generated, /etc/tor/torrc_custom')).toEqual([
			'/var/run/tor/torrc_generated',
			'/etc/tor/torrc_custom',
		]);
	});
});
