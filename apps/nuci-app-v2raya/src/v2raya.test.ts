// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { extractPort, webUiUrl } from './v2raya';

describe('v2raya helpers', () => {
	it('extracts port from IPv4 and IPv6 listen addresses', () => {
		expect(extractPort('0.0.0.0:2017')).toBe('2017');
		expect(extractPort('[::]:2018')).toBe('2018');
		expect(extractPort('invalid')).toBe('2017');
	});

	it('formats Web UI URL cleanly', () => {
		expect(webUiUrl('192.168.1.1', '0.0.0.0:2018')).toBe('http://192.168.1.1:2018/');
		expect(webUiUrl('::1', '127.0.0.1:2017')).toBe('http://[::1]:2017/');
	});
});
