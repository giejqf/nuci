// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { fields, validate } from './validate';
test('native settings preserve literal credentials and support bounded polling', () => {
	expect(fields).toHaveLength(21);
	for (const [k, v] of [
		['url', 'https://api.example.com/v1/'],
		['url', 'http://[::1]:8080/'],
		['secret', 'key " : # & \\ literal'],
		['device', 'eth0.10'],
		['duration', '1000ms'],
		['duration', '24h'],
		['priority', '-10'],
	])
		expect(validate(k!, v!)).toBeNull();
});
test('reject invalid endpoints, devices, nft quoting and durations', () => {
	for (const [k, v] of [
		['url', 'file:///etc/passwd'],
		['url', 'https://user:pass@api.example.com'],
		['device', 'eth0;drop'],
		['text', 'x";drop'],
		['duration', '1ms'],
		['duration', '25h'],
		['priority', '301'],
		['secret', 'x\ny'],
	])
		expect(validate(k!, v!)).not.toBeNull();
});
