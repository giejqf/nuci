// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	validateCidr4,
	validateHostEntry,
	validateKey,
	validatePort,
	validateUInt,
	validateUrl,
} from './validate';

describe('rustdesk-server validators', () => {
	it('validates ports, integers, base64 keys and URLs', () => {
		expect(validatePort('21116')).toBeNull();
		expect(validatePort('0')).toBe('app.rustdesk.err.port');
		expect(validatePort('70000')).toBe('app.rustdesk.err.port');

		expect(validateUInt('0')).toBeNull();
		expect(validateUInt('-1')).toBe('app.rustdesk.err.uint');

		expect(validateKey('Abc123+/=')).toBeNull();
		expect(validateKey('bad key!')).toBe('app.rustdesk.err.key');

		expect(validateUrl('https://rustdesk.example/dl')).toBeNull();
		expect(validateUrl('ftp://bad')).toBe('app.rustdesk.err.url');
		expect(validateUrl('https://x;rm')).toBe('app.rustdesk.err.url');
	});

	it('validates IPv4 CIDR masks and host[:port] server entries', () => {
		expect(validateCidr4('192.168.1.0/24')).toBeNull();
		expect(validateCidr4('192.168.1.0/33')).toBe('app.rustdesk.err.cidr4');
		expect(validateCidr4('bad')).toBe('app.rustdesk.err.cidr4');

		expect(validateHostEntry('relay.example.com')).toBeNull();
		expect(validateHostEntry('relay.example.com:21117')).toBeNull();
		expect(validateHostEntry('relay.example.com:0')).toBe('app.rustdesk.err.host');
	});
});
