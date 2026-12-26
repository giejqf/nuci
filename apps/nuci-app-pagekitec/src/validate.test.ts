// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await vi.importActual('../../../packages/ui/src/validators.ts'),
}));
import { kitename, kitesecret, missing, wsPort } from './validate';

describe('pagekitec settings', () => {
	it('wants a full host name', () => {
		expect(kitename('')).toBeNull();
		expect(kitename('router.pagekite.me')).toBeNull();
		expect(kitename('bad host')).not.toBeNull();
		expect(kitename('nodot')).not.toBeNull();
	});

	it('refuses secrets the init script would split or expand', () => {
		expect(kitesecret('')).toBeNull();
		expect(kitesecret('a1b2-c3_d4')).toBeNull();
		for (const bad of ['two words', 'tab\t', 'any*', 'what?', '[ab]', 'ü'])
			expect(kitesecret(bad)).toBe('pagekitec.err_secret');
	});

	it('takes a port or 0', () => {
		expect(wsPort('')).toBeNull();
		expect(wsPort('0')).toBeNull();
		expect(wsPort('8083')).toBeNull();
		expect(wsPort('70000')).not.toBeNull();
		expect(wsPort('abc')).not.toBeNull();
	});

	it('tells why the client cannot run', () => {
		const of = (o: Record<string, string>) => missing((k) => o[k] ?? '');
		const kite = { kitename: 'a.example', kitesecret: 's' };
		expect(of({ kitename: 'a.example' })).toBe('need_kite');
		expect(of({ ...kite, simple_ws: '0' })).toBe('need_service');
		expect(of({ ...kite, simple_ws: '8083' })).toBeNull();
		expect(of({ ...kite, simple_ssh: '1' })).toBeNull();
	});
});
