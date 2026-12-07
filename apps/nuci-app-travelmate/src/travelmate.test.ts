// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { validateMetric, validateSetupIface } from './travelmate';

describe('travelmate validators', () => {
	it('validates uplink interface/zone names and routing metric', () => {
		expect(validateSetupIface('trm_wwan')).toBe(true);
		expect(validateSetupIface('wan')).toBe(true);
		expect(validateSetupIface('bad-iface')).toBe(false);
		expect(validateSetupIface('a'.repeat(16))).toBe(false);
		expect(validateMetric('100')).toBe(true);
		expect(validateMetric('abc')).toBe(false);
	});
});
