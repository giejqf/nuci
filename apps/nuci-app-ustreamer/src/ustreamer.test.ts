// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { flagOpt, streamUrl, strOpt, validPort } from './ustreamer';

describe('ustreamer helpers', () => {
	it('reads video0 UCI options', () => {
		const sec = {
			'.name': 'video0',
			'.type': 'ustreamer',
			'.anonymous': false,
			enabled: '1',
			device: '/dev/video0',
			resolution: '1280x720',
			port: '8085',
			slowdown: '1',
		};
		expect(flagOpt(sec, 'enabled', false)).toBe(true);
		expect(strOpt(sec, 'resolution', '640x480')).toBe('1280x720');
		expect(strOpt(sec, 'port', '8080')).toBe('8085');
		expect(flagOpt(sec, 'slowdown', false)).toBe(true);
	});

	it('validates ports and builds safe credential-free stream URLs', () => {
		expect(validPort('8080')).toBe(true);
		expect(validPort('0')).toBe(false);
		expect(streamUrl('192.168.1.1', '8085')).toBe('http://192.168.1.1:8085/');
		expect(streamUrl('::1', '')).toBe('http://[::1]:8080/');
	});
});
