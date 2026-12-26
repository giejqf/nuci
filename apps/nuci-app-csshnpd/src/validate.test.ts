// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { args, argsValid, atsign, device, managers, otp, path, user } from './validate';

test('identities, paths and arguments the daemon accepts', () => {
	expect(atsign('@nucitest')).toBeNull();
	expect(managers('@one,@two')).toBeNull();
	expect(device('router_1')).toBeNull();
	expect(otp('ABC123')).toBeNull();
	expect(otp('SemiPermanent1')).toBeNull();
	expect(path('/root')).toBeNull();
	for (const v of [
		'',
		'-v --root-domain=127.0.0.1:43211 -k /tmp/test.atKeys --permit-open=localhost:22',
		'--root-domain proxy:proxy0001.atsign.org:443 -s -S no-pty,permitopen="localhost:22"',
		'--policy-cache-size=0 --client-key-check-secs 86400 --require-enrollment-signature',
		'-u --storage-path=/tmp',
	])
		expect(argsValid(v), v).toBe(true);
	for (const v of [
		'--help',
		'$(touch /tmp/pwn)',
		'--key-file=/etc/shadow',
		'--root-domain=localhost:65536',
		'--local-sshd-port=0',
		'--policy-cache-size=65',
		'--client-key-check-secs=86401',
		'--permit-open="x"',
		'--key-file',
		'--unknown',
		'--constructor=x',
		'-a @other',
	])
		expect(argsValid(v), v).toBe(false);
});

test('passcodes, names, spaces and control characters are rejected', () => {
	for (const result of [
		atsign('@bad name'),
		managers('@one,'),
		device('UPPER'),
		device('x'.repeat(37)),
		otp('ABC12'),
		path('/root/../etc'),
		user('root\nother'),
		args('-v\n--help'),
	])
		expect(result).toMatch(/^csshnpd\.invalid_/);
});
