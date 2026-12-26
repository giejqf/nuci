// SPDX-License-Identifier: Apache-2.0
/** Settings feed an init script which recursively changes ownership of these directories. */
export function directory(value: string): string | null {
	return value.startsWith('/') &&
		value !== '/' &&
		value !== '/etc' &&
		!value.endsWith('/') &&
		!/[\0\r\n]/.test(value) &&
		!value.split('/').some((p) => p === '.' || p === '..')
		? null
		: 'adguardhome.invalid_path';
}
export function configFile(value: string): string | null {
	const parent = value.slice(0, value.lastIndexOf('/'));
	return directory(parent) === null && /\.ya?ml$/i.test(value) && directory(value) === null
		? null
		: 'adguardhome.invalid_config';
}
/** User and group names, as the shadow tools accept them. */
export function account(value: string): string | null {
	return /^[a-z_][a-z0-9_-]{0,31}$/.test(value) ? null : 'adguardhome.invalid_account';
}
