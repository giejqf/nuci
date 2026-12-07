// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { idOk, pathOk, parseArgs } from './validate';
test('IDs, executable locations and argument arrays', () => {
	expect(idOk('test_1')).toBe(true);
	expect(idOk('../x')).toBe(false);
	expect(pathOk('/bin/echo')).toBe(true);
	expect(pathOk('/bin/../sh')).toBe(false);
	expect(pathOk('/tmp/x')).toBe(false);
	expect(parseArgs('["hello world","$(reboot)",""]')).toEqual(['hello world', '$(reboot)', '']);
});
test('argument bounds and malformed arrays', () => {
	for (const s of [
		'{}',
		'[1]',
		'null',
		'["\\u0000"]',
		'["\\n"]',
		JSON.stringify(Array(33).fill('x')),
		JSON.stringify(['é'.repeat(1100)]),
	])
		expect(parseArgs(s)).toBeNull();
});
