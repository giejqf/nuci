// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { safeHttpUrl, sourceStatusUrl } from './validate';

describe('olsr-services validators', () => {
	it('allows only http/https URLs and blocks script/data schemes', () => {
		expect(safeHttpUrl('http://mesh.local:80/')).toBe('http://mesh.local/');
		expect(safeHttpUrl('https://wiki.mesh/docs')).toBe('https://wiki.mesh/docs');
		expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
		expect(safeHttpUrl('data:text/html,hi')).toBeNull();
		expect(safeHttpUrl('ftp://host/file')).toBeNull();
	});

	it('builds source status links only for valid IPv4/IPv6 addresses', () => {
		expect(sourceStatusUrl('10.0.0.1', 'ipv4')).toBe('http://10.0.0.1/');
		expect(sourceStatusUrl('999.0.0.1', 'ipv4')).toBeNull();
		expect(sourceStatusUrl('fd00::1', 'ipv6')).toBe('http://[fd00::1]/');
		expect(sourceStatusUrl('bad host', 'ipv6')).toBeNull();
	});
});
