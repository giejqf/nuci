// SPDX-License-Identifier: Apache-2.0
export const shareFields = [
	['name', 'text'],
	['path', 'text'],
	['browseable', 'yesno'],
	['read_only', 'yesno'],
	['force_root', 'bool'],
	['users', 'text'],
	['guest_ok', 'yesno'],
	['inherit_owner', 'yesno'],
	['hide_dot_files', 'yesno'],
	['create_mask', 'mask'],
	['dir_mask', 'mask'],
] as const;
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
export function fieldOk(key: string, v: string): boolean {
	if (!v) return true;
	if (v.length > 1024 || /[\0\r\n]/.test(v)) return false;
	if (key === 'workgroup') return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(v);
	if (key === 'description') return v.length <= 128 && !/[#&\\]/.test(v);
	if (key === 'name')
		return (
			v.length <= 64 &&
			v.trim() === v &&
			!['[', ']', '/', '\\', ':', '='].some((ch) => v.includes(ch)) &&
			!['global', 'ipc$'].includes(v.toLowerCase())
		);
	if (key === 'path')
		return (
			v.startsWith('/') &&
			!v.split('/').some((p) => p === '.' || p === '..') &&
			!['[', ']', '\\'].some((ch) => v.includes(ch))
		);
	if (key === 'users')
		return (
			v.split(/[ ,]+/).length <= 64 &&
			v.split(/[ ,]+/).every((n) => /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/.test(n))
		);
	if (key === 'create_mask' || key === 'dir_mask') return /^0?[0-7]{3}$/.test(v);
	return true;
}
export function validate(values: Record<string, string>): string | null {
	for (const [key] of shareFields)
		if (!fieldOk(key, values[key] ?? '') || (['name', 'path'].includes(key) && !values[key]))
			return key;
	return null;
}
