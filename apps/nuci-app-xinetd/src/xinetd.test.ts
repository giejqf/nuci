// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { isServiceEnabled, listArr, validPort, validServiceName } from './xinetd';

describe('xinetd helpers', () => {
	it('interprets disable yes/no and list fields', () => {
		expect(
			isServiceEnabled({
				'.name': 's1',
				'.type': 'service',
				'.anonymous': true,
				disable: 'no',
			}),
		).toBe(true);
		expect(
			isServiceEnabled({
				'.name': 's2',
				'.type': 'service',
				'.anonymous': true,
				disable: 'yes',
			}),
		).toBe(false);
		expect(
			listArr(
				{
					'.name': 's1',
					'.type': 'service',
					'.anonymous': true,
					log_on_success: ['PID', 'HOST'],
				},
				'log_on_success',
			),
		).toEqual(['PID', 'HOST']);
	});

	it('validates service names and ports', () => {
		expect(validServiceName('nuci_echo')).toBe(true);
		expect(validServiceName('bad name!')).toBe(false);
		expect(validPort('19876')).toBe(true);
		expect(validPort('0')).toBe(false);
	});
});
