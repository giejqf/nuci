// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { optionsFile, word } from './validate';

describe('rp-pppoe-server validators', () => {
	it('keeps names to one shell word', () => {
		for (const v of ['', 'NuCI-AC', 'fiber.lan', 'isp@example.org', 'a'.repeat(64)])
			expect(word(v), v).toBeNull();
		for (const v of ['two words', '*', 'a;b', '$(id)', "it's", 'a\nb', 'a'.repeat(65)])
			expect(word(v), v).toBe('app.pppoe.err.word');
	});

	it('accepts absolute paths without spaces', () => {
		for (const v of ['', '/etc/ppp/pppoe-server-options', '/srv/ppp/a..b'])
			expect(optionsFile(v), v).toBeNull();
		for (const v of ['etc/ppp/options', '/etc/../shadow', '/etc/ppp/my options'])
			expect(optionsFile(v), v).toBe('app.pppoe.err.path');
	});
});
