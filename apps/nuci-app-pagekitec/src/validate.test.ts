// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { kitenameOk, wsPortOk } from './validate';

describe('pagekitec validators', () => {
	it('validates kite hostnames', () => {
		expect(kitenameOk('')).toBe(true);
		expect(kitenameOk('router.pagekite.me')).toBe(true);
		expect(kitenameOk('bad host')).toBe(false);
		expect(kitenameOk('nodot')).toBe(false);
	});

	it('validates optional WebSocket port', () => {
		expect(wsPortOk('')).toBe(true);
		expect(wsPortOk('0')).toBe(true);
		expect(wsPortOk('8083')).toBe(true);
		expect(wsPortOk('70000')).toBe(false);
		expect(wsPortOk('abc')).toBe(false);
	});
});
