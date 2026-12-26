// SPDX-License-Identifier: Apache-2.0
//
// The `credentials` list of an acme "cert" section holds NAME=VALUE entries.
// OpenWrt's init script passes each one to `eval procd_append_param env "$1"`,
// so an entry is shell code: this module only ever writes NAME='VALUE' with a
// plain variable name and a value that cannot leave the single quotes. Stored
// values are never read back: the page needs only the names.

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ENTRY_RE = /^([A-Za-z_][A-Za-z0-9_]*)=/;
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const UNSAFE_VALUE_RE = /['\u0000-\u001f\u007f]/;

/** The variables a list sets, without their values. */
export const credentialNames = (list: readonly string[]): string[] => [
	...new Set(list.map((e) => ENTRY_RE.exec(e)?.[1]).filter((n) => n !== undefined)),
];

/** An i18n key when the value cannot be written safely, else null. */
export const credentialValidator = (v: string): string | null =>
	UNSAFE_VALUE_RE.test(v) ? 'acme.credential_invalid' : null;

/** For the few providers whose script does not document its variables. */
export const nameValidator = (v: string): string | null =>
	v === '' || NAME_RE.test(v) ? null : 'acme.cred_name_invalid';

/**
 * The list with what was typed on top: a value replaces the entry of its
 * variable or is added at the end. Empty values and ones that cannot be
 * written change nothing, other entries stay as they are.
 */
export function withCredentials(
	list: readonly string[],
	typed: readonly (readonly [name: string, value: string])[],
): string[] {
	let out = [...list];
	for (const [name, value] of typed) {
		if (value === '' || !NAME_RE.test(name) || credentialValidator(value)) continue;
		const entry = `${name}='${value}'`;
		const at = out.findIndex((e) => ENTRY_RE.exec(e)?.[1] === name);
		out = out.filter((e, i) => i === at || ENTRY_RE.exec(e)?.[1] !== name);
		if (at < 0) out.push(entry);
		else out[at] = entry;
	}
	return out;
}
