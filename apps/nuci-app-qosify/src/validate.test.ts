// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { bandwidthOk, dscpOrClassOk, sectionNameOk, uintOk } from './validate';

describe('qosify validators', () => {
	it('validates section names and bandwidth rates', () => {
		expect(sectionNameOk('wan')).toBe(true);
		expect(sectionNameOk('bad name')).toBe(false);
		expect(bandwidthOk('100mbit')).toBe(true);
		expect(bandwidthOk('500kbit')).toBe(true);
		expect(bandwidthOk('fast')).toBe(false);
	});

	it('validates DSCP values/classes and integers', () => {
		expect(dscpOrClassOk('CS0')).toBe(true);
		expect(dscpOrClassOk('+besteffort')).toBe(true);
		expect(dscpOrClassOk('AF41')).toBe(true);
		expect(dscpOrClassOk('bad dscp')).toBe(false);
		expect(uintOk('500')).toBe(true);
		expect(uintOk('-1')).toBe(false);
	});
});
