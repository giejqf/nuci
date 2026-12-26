// SPDX-License-Identifier: Apache-2.0
//
// The stock init script puts the global options into smb.conf with `sed`
// (delimiter `#`) and the share name into a printf format, all unescaped:
// the characters refused here would break the generated file.
import type { Validator } from '@nuci/ui';

const CONTROL = /\p{Cc}/u;

/** Workgroup, description, character set. */
export const globalText: Validator = (v) =>
	/[#&\\<>[\]{};%?="|]/.test(v) || CONTROL.test(v) ? 'app.samba4.err_text' : null;

/** `taken`: the other shares' names. Windows and Samba ignore the case. */
export const shareName =
	(taken: () => string[]): Validator =>
	(v) => {
		const name = v.trim().toLowerCase();
		if (!name || v.length > 80 || /[[\]<>\\/:*?"|;%=,+#{}]/.test(v) || CONTROL.test(v))
			return 'app.samba4.err_name';
		// [global] holds the server settings.
		return name === 'global' || taken().some((n) => n.trim().toLowerCase() === name)
			? 'app.samba4.err_name_taken'
			: null;
	};

export const sharePath: Validator = (v) =>
	!v.startsWith('/') || v.split('/').includes('..') || CONTROL.test(v)
		? 'app.samba4.err_path'
		: null;

export const mask: Validator = (v) =>
	v === '' || /^[0-7]{3,4}$/.test(v) ? null : 'app.samba4.err_mask';

/** Names separated by spaces or commas; `@group` for the members of a group. */
export const users: Validator = (v) =>
	v === '' || /^@?[A-Za-z0-9._$-]+([\s,]+@?[A-Za-z0-9._$-]+)*$/.test(v)
		? null
		: 'app.samba4.err_users';

/** VFS modules separated by spaces, each with an optional ":instance". */
export const modules: Validator = (v) =>
	v === '' || /^[a-z0-9_]+(:[A-Za-z0-9_]+)?( +[a-z0-9_]+(:[A-Za-z0-9_]+)?)*$/.test(v)
		? null
		: 'app.samba4.err_modules';
