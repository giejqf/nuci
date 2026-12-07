// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { validate, argsValid } from './validate';
test('native identities, paths and argument allowlist', () => {
	for (const [k, v] of [
		['atsign', '@nucitest'],
		['managers', '@one,@two'],
		['device', 'router_1'],
		['otp', 'ABC123'],
		['path', '/root'],
		['path', '/tmp/key.atKeys'],
	])
		expect(validate(k!, v!)).toBeNull();
	expect(
		argsValid(
			'-v --root-domain=127.0.0.1:43211 -k /tmp/test.atKeys --permit-open=localhost:22',
		),
	).toBe(true);
	for (const v of [
		'--help',
		'$(touch /tmp/pwn)',
		'--key-file=/etc/shadow',
		'--root-domain=localhost:65536',
		'--local-sshd-port=0',
		'--unknown',
	])
		expect(argsValid(v)).toBe(false);
});
test('OTP, names, whitespace and control input are rejected', () => {
	for (const [k, v] of [
		['atsign', '@bad name'],
		['managers', '@one,'],
		['device', 'UPPER'],
		['device', 'x'.repeat(37)],
		['otp', 'ABC12'],
		['path', '/root/../etc'],
		['user', 'root\nother'],
	])
		expect(validate(k!, v!)).not.toBeNull();
});
