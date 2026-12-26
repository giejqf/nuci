// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { hasDownlink, networkChoices } from './validate';

describe('omcproxy choices', () => {
	it('keeps stored networks that are gone, so saving does not drop them', () => {
		expect(networkChoices(['lan', 'wan'], ['lan', 'guest'])).toEqual([
			{ value: 'lan', label: 'lan' },
			{ value: 'wan', label: 'wan' },
			{ value: 'guest', label: 'guest' },
		]);
		expect(networkChoices([], [''])).toEqual([]);
	});

	it('requires a downlink', () => {
		expect(hasDownlink([])).toBe('omcproxy.err_downlink');
		expect(hasDownlink(['lan'])).toBeNull();
	});
});
