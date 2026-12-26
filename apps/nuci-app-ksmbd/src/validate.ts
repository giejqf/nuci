// SPDX-License-Identifier: Apache-2.0
//
// What the plugin accepts (rpcd/lib/nuci/app/ksmbd.uc): the init script writes
// these into an INI file, partly through sed, without quoting them.

import type { Validator } from '@nuci/ui';

export const MAX_SHARES = 128;
/** smb.conf's own defaults apply to options that are not set. */
export const defaults: Record<string, string> = {
	browseable: 'yes',
	read_only: 'no',
	force_root: '0',
	guest_ok: 'yes',
	inherit_owner: 'no',
	hide_dot_files: 'yes',
	create_mask: '0666',
	dir_mask: '0777',
};

const has = (v: string, chars: string) => [...chars].some((c) => v.includes(c));
const line = (v: string, max = 1024) => v.length <= max && !/\p{Cc}/u.test(v);

function check(ok: (v: string) => boolean, message: string): Validator {
	return (v) => (v === '' || ok(v) ? null : message);
}

export const workgroup = check(
	(v) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(v),
	'ksmbd.invalid_workgroup',
);
export const description = check((v) => line(v, 128) && !has(v, '#&\\'), 'ksmbd.invalid_text');
export const shareName = check(
	(v) =>
		line(v, 64) &&
		v.trim() === v &&
		!has(v, '[]/\\:=') &&
		!['global', 'ipc$'].includes(v.toLowerCase()),
	'ksmbd.invalid_name',
);
export const sharePath = check(
	(v) =>
		line(v) &&
		v.startsWith('/') &&
		!v.split('/').some((p) => p === '.' || p === '..') &&
		!has(v, '[]\\'),
	'ksmbd.invalid_path',
);
export const users = check((v) => {
	const names = v.split(/[ ,]+/);
	return names.length <= 64 && names.every((n) => /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/.test(n));
}, 'ksmbd.invalid_users');
export const mask = check((v) => /^0?[0-7]{3}$/.test(v), 'ksmbd.invalid_mask');

/** The template must stay one the init script can fill in. */
export const templateText: Validator = (v) => {
	const first = v
		.split(/\r?\n/)
		.map((l) => l.trim())
		.find((l) => l && !/^[#;]/.test(l));
	return first?.toLowerCase() === '[global]' &&
		['|NAME|', '|DESCRIPTION|', '|WORKGROUP|', '|INTERFACES|'].every((k) => v.includes(k)) &&
		new Blob([v]).size <= 16384
		? null
		: 'ksmbd.invalid_template';
};
