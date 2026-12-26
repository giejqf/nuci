// SPDX-License-Identifier: Apache-2.0
import type { Entry } from './api';
export function name(value: string): string | null {
	return value !== '.' &&
		value !== '..' &&
		new TextEncoder().encode(value).length > 0 &&
		new TextEncoder().encode(value).length <= 255 &&
		!value
			.split('')
			.some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || c === '/') &&
		!value.startsWith('.nuci-upload-')
		? null
		: 'filebrowser.invalid_name';
}
export function path(value: string): string | null {
	return value.startsWith('/') &&
		new TextEncoder().encode(value).length <= 1024 &&
		value
			.split('/')
			.filter(Boolean)
			.every((v) => name(v) === null)
		? null
		: 'filebrowser.invalid_path';
}
export function join(dir: string, value: string): string {
	return (dir === '/' ? '' : dir) + '/' + value;
}
export function mode(value: number): string {
	return (value & 4095).toString(8).padStart(3, '0');
}

/** A directory or a link to one. `directory` alone is false for those that may not be opened. */
export const folder = (e: Entry) => e.directory || e.type === 'directory';
