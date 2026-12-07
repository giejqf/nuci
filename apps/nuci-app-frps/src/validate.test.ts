// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { allowPorts } from './validate';

test('accepts INI port scalars and ordered ranges', () => {
	for (const v of ['', '1', '65535', '6080, 8000-8100', '80-80'])
		expect(allowPorts(v)).toBeNull();
});
test('refuses malformed ranges, empty entries and out-of-range ports', () => {
	for (const v of ['0', '65536', '-1', '81-80', '80:90', '80,', ',80', '80;reboot', '1-65536'])
		expect(allowPorts(v)).toBe('frps.invalid_ports');
});
