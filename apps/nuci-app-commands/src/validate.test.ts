// SPDX-License-Identifier: Apache-2.0
import { expect, test } from 'vitest';
import { argsError, commandLine, idError, pathError, toArgs } from './validate';

test('names and program locations', () => {
	expect(idError('test_1')).toBeNull();
	for (const id of ['../x', 'Test', '1st', 'a-b', 'a'.repeat(25), 'ok\n'])
		expect(idError(id)).toBe('commands.id_invalid');
	expect(pathError('/bin/echo')).toBeNull();
	expect(pathError('/etc/nuci/commands/report.sh')).toBeNull();
	for (const path of ['/bin/../sh', '/tmp/x', 'echo', '/bin/', '/bin/a b', '/bin/echo\n/tmp/x'])
		expect(pathError(path)).toBe('commands.path_invalid');
});

test('arguments are lines, taken literally', () => {
	expect(toArgs('')).toEqual([]);
	expect(toArgs('hello world\n$(reboot)\n; ls\n')).toEqual(['hello world', '$(reboot)', '; ls']);
	expect(toArgs('  a\n\nb\r\n\n')).toEqual(['  a', '', 'b']);
	expect(argsError('-la\n/tmp')).toBeNull();
	expect(argsError('a\0b')).toBe('commands.args_invalid');
	for (const text of [
		'x\n'.repeat(33),
		'é'.repeat(1100),
		Array(9).fill('x'.repeat(1000)).join('\n'),
	])
		expect(argsError(text)).toBe('commands.args_too_long');
});

test('the shown command line quotes what is not a plain word', () => {
	expect(commandLine('/bin/echo', ['-n', 'a b', '$(x)', ''])).toBe(
		'/bin/echo -n "a b" "$(x)" ""',
	);
});
