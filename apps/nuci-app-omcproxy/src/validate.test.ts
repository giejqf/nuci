// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { downlinksOk, networkOk, parseDownlinks, scopeOk } from './validate';

describe('omcproxy validators', () => {
	it('validates scopes and logical interface names', () => {
		expect(scopeOk('')).toBe(true);
		expect(scopeOk('global')).toBe(true);
		expect(scopeOk('organization')).toBe(true);
		expect(scopeOk('invalid')).toBe(false);
		expect(networkOk('wan')).toBe(true);
		expect(networkOk('wan6')).toBe(true);
		expect(networkOk('bad iface')).toBe(false);
	});

	it('parses downlinks and prevents self-looping uplink', () => {
		expect(parseDownlinks('lan, guest')).toEqual(['lan', 'guest']);
		expect(downlinksOk(['lan', 'guest'], 'wan')).toBe(true);
		expect(downlinksOk(['wan'], 'wan')).toBe(false);
		expect(downlinksOk([], 'wan')).toBe(false);
	});
});
