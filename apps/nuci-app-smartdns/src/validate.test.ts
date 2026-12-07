// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	validateDownloadUrl,
	validateIpset,
	validateNftset,
	validatePort,
	validateProxyUrl,
	validateSpeedCheck,
} from './validate';

describe('smartdns validators', () => {
	it('validates ports, speed check mode, ipset and nftset syntax', () => {
		expect(validatePort('6053')).toBeNull();
		expect(validatePort('0')).toBe('app.smartdns.err.port');

		expect(validateSpeedCheck('ping,tcp:80,tcp:443')).toBeNull();
		expect(validateSpeedCheck('none')).toBeNull();
		expect(validateSpeedCheck('tcp:')).toBe('app.smartdns.err.speedCheck');
		expect(validateSpeedCheck('udp:53')).toBe('app.smartdns.err.speedCheck');

		expect(validateIpset('#4:lan_set,other_set')).toBeNull();
		expect(validateIpset('#5:bad')).toBe('app.smartdns.err.ipset');

		expect(validateNftset('#4:inet#fw4#my_set')).toBeNull();
		expect(validateNftset('inet#fw4#my_set')).toBe('app.smartdns.err.nftset');
	});

	it('validates proxy and download URLs', () => {
		expect(validateProxyUrl('socks5://127.0.0.1:1080')).toBeNull();
		expect(validateProxyUrl('https://bad')).toBe('app.smartdns.err.proxy');

		expect(validateDownloadUrl('https://example.com/list.txt')).toBeNull();
		expect(validateDownloadUrl('file:///etc/passwd')).toBe('app.smartdns.err.url');
	});
});
