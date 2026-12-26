// SPDX-License-Identifier: Apache-2.0
// The same rules as nuci.commands (rpcd/lib/nuci/app/commands.uc). Each returns
// a message key, or null when the value is fine.

export const idError = (v: string) =>
	/^[a-z][a-z0-9_]{0,23}$/.test(v) ? null : 'commands.id_invalid';

export const pathError = (v: string) =>
	v.length <= 512 &&
	/^\/(?:bin|sbin|usr\/bin|usr\/sbin|usr\/libexec|etc\/nuci\/commands)\/[A-Za-z0-9_./+-]+$/.test(
		v,
	) &&
	!v.split('/').some((x) => x === '.' || x === '..')
		? null
		: 'commands.path_invalid';

/** One argument per line, taken literally. Empty lines at the end do not count. */
export function toArgs(text: string): string[] {
	const lines = text.split(/\r?\n/);
	while (lines.length && lines.at(-1) === '') lines.pop();
	return lines;
}

export function argsError(text: string): string | null {
	const args = toArgs(text);
	const bytes = args.map((a) => new TextEncoder().encode(a).length);
	if (args.some((a) => /[\0\r]/.test(a))) return 'commands.args_invalid';
	return args.length > 32 ||
		bytes.some((n) => n > 2048) ||
		bytes.reduce((sum, n) => sum + n, 0) > 8192
		? 'commands.args_too_long'
		: null;
}

/** For display: words that are not plain are quoted, so their borders show. */
export const commandLine = (executable: string, args: string[]) =>
	[executable, ...args]
		.map((a) => (/^[A-Za-z0-9_./:=,@%+-]+$/.test(a) ? a : JSON.stringify(a)))
		.join(' ');
