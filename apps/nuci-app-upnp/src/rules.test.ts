// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { ports } from './rules';

describe('ports', () => {
	it('accepts what the init script reads, including the stock deny-all range', () => {
		for (const v of ['', '80', '0-65535', '1024-65535', '5000:5010'])
			expect(ports(v), v).toBeNull();
	});
	it('refuses anything else', () => {
		for (const v of ['65536', '10-5', '80,443', '-1', '1-2-3', 'http', '1-70000'])
			expect(ports(v), v).toBe('validate.port_range');
	});
});
