// SPDX-License-Identifier: Apache-2.0
//
// The `credentials` list of an acme "cert" section holds NAME=VALUE entries.
// OpenWrt's init script passes each one to `eval procd_append_param env "$1"`,
// so an entry is shell code: this module only ever writes NAME='VALUE' with a
// plain variable name and a value that cannot leave the single quotes.

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ENTRY_RE = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/;
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const UNSAFE_VALUE_RE = /['\u0000-\u001f\u007f]/;

/** Value of an entry: the quotes the package's examples use are removed. */
function unquote(v: string): string {
	const q = v[0];
	return v.length >= 2 && (q === '"' || q === "'") && v.at(-1) === q ? v.slice(1, -1) : v;
}

export function parseCredentials(list: readonly string[]): Map<string, string> {
	const out = new Map<string, string>();
	for (const entry of list) {
		const m = ENTRY_RE.exec(entry);
		if (m) out.set(m[1]!, unquote(m[2]!));
	}
	return out;
}

/** An i18n key when the value cannot be written safely, else null. */
export const credentialValidator = (v: string): string | null =>
	UNSAFE_VALUE_RE.test(v) ? 'acme.credential_invalid' : null;

/**
 * The list with `name` set to `value` (replacing the entry in place) or, for
 * an empty value, removed. Entries that are not NAME=VALUE stay as they are.
 */
export function withCredential(list: readonly string[], name: string, value: string): string[] {
	if (!NAME_RE.test(name)) throw new Error(`invalid variable name: ${name}`);
	if (credentialValidator(value)) throw new Error('invalid credential value');
	const entry = `${name}='${value}'`;
	const out: string[] = [];
	let done = false;
	for (const e of list) {
		if (ENTRY_RE.exec(e)?.[1] !== name) {
			out.push(e);
		} else if (!done && value !== '') {
			out.push(entry);
			done = true;
		}
	}
	if (!done && value !== '') out.push(entry);
	return out;
}

/** The list without the entries for these variable names. */
export function withoutCredentials(list: readonly string[], names: readonly string[]): string[] {
	return list.filter((e) => {
		const n = ENTRY_RE.exec(e)?.[1];
		return n === undefined || !names.includes(n);
	});
}

/** How many entries are for variables outside `names`. */
export function otherCredentials(list: readonly string[], names: readonly string[]): number {
	return list.filter((e) => !names.includes(ENTRY_RE.exec(e)?.[1] ?? '')).length;
}

/* eslint-disable no-control-regex -- control characters are exactly what is refused */
const ENTRY_VALUE_RE =
	/^[A-Za-z_][A-Za-z0-9_]*=('[^'\u0000-\u001f\u007f]*'|"[^"$`\\\u0000-\u001f\u007f]*"|[A-Za-z0-9_.:/@+,=%-]*)$/;
/* eslint-enable no-control-regex */

/**
 * A whole NAME=VALUE entry typed by hand (for providers whose script does not
 * document its variables): the value is a single-quoted string or a plain word.
 */
export const entryValidator = (v: string): string | null =>
	v === '' || ENTRY_VALUE_RE.test(v) ? null : 'acme.entry_invalid';
