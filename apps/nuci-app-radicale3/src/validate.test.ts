// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	parseWebUrl,
	validateHostPort,
	validatePath,
	validateUInt,
	validateUsername,
} from './validate';

describe('radicale3 validators', () => {
	it('validates host:port, uint, paths and usernames', () => {
		expect(validateHostPort('127.0.0.1:5232')).toBeNull();
		expect(validateHostPort('[::1]:5232')).toBeNull();
		expect(validateHostPort('0.0.0.0:65535')).toBeNull();
		expect(validateHostPort('127.0.0.1:0')).toBe('app.radicale3.err.hostPort');
		expect(validateHostPort('bad')).toBe('app.radicale3.err.hostPort');

		expect(validateUInt('')).toBeNull();
		expect(validateUInt('20')).toBeNull();
		expect(validateUInt('-1')).toBe('app.radicale3.err.uint');

		expect(validatePath('/var/radicale3/data')).toBeNull();
		expect(validatePath('relative/path')).toBe('app.radicale3.err.path');
		expect(validatePath('/etc/../shadow')).toBe('app.radicale3.err.path');

		expect(validateUsername('alice.1', ['bob'])).toBeNull();
		expect(validateUsername('', [])).toBe('app.radicale3.err.userRequired');
		expect(validateUsername('bad user', [])).toBe('app.radicale3.err.userChars');
		expect(validateUsername('bob', ['bob'])).toBe('app.radicale3.err.userDuplicate');
	});

	it('derives web interface URL and detects loopback-only listeners', () => {
		expect(parseWebUrl(['127.0.0.1:5232', '[::1]:5232'], false, 'router.lan')).toEqual({
			url: null,
			loopbackOnly: true,
		});
		expect(parseWebUrl(['0.0.0.0:5232'], false, '192.168.1.1')).toEqual({
			url: 'http://192.168.1.1:5232',
			loopbackOnly: false,
		});
		expect(parseWebUrl(['192.168.1.1:5443'], true, '192.168.1.1')).toEqual({
			url: 'https://192.168.1.1:5443',
			loopbackOnly: false,
		});
	});
});
