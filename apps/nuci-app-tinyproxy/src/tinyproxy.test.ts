// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { formatList, parseList, validatePort, validateUpstreamVia } from './tinyproxy';

describe('tinyproxy helpers', () => {
	it('validates listen ports and upstream proxy endpoints', () => {
		expect(validatePort('8888')).toBe(true);
		expect(validatePort('0')).toBe(false);
		expect(validatePort('70000')).toBe(false);
		expect(validateUpstreamVia('10.0.0.1:8080')).toBe(true);
		expect(validateUpstreamVia('socks5 10.0.0.1:1080')).toBe(true);
		expect(validateUpstreamVia('invalid-via')).toBe(false);
	});

	it('parses and formats UCI list options', () => {
		expect(parseList('127.0.0.1, 192.168.1.0/24')).toEqual(['127.0.0.1', '192.168.1.0/24']);
		expect(formatList(['443', '563'])).toBe('443, 563');
	});
});
