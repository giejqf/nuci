// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export const CHUNK = 32768,
	MAX_FILE = 268435456;
export interface Metadata {
	type: string;
	size: number;
	mtime: number;
	mode: number;
	uid: number;
	gid: number;
	version: string;
	writable: boolean;
}
export interface Entry extends Metadata {
	name: string;
	directory: boolean;
	readable: boolean;
}
export interface Listing {
	next: string | null;
	writable: boolean;
	path: string;
	parent: string;
	entries: Entry[];
	truncated: boolean;
}
export interface FileInfo extends Metadata {
	path: string;
}
export interface Account {
	name: string;
	id: number;
}
export const filemanagerApi = (host: HostContext) => ({
	accounts: () =>
		host.call<{ users: Account[]; groups: Account[] }>('nuci.filemanager', 'accounts', {}),
	editBegin: (path: string, revision: string, size: number) =>
		host.call<{ id: string }>('nuci.filemanager', 'edit_begin', { path, revision, size }),
	properties: (path: string, revision: string, mode: string, uid: number, gid: number) =>
		host.call('nuci.filemanager', 'properties', { path, revision, mode, uid, gid }),
	duplicate: (path: string, to: string, revision: string) =>
		host.call<{ id: string }>('nuci.filemanager', 'duplicate', { path, to, revision }),
	copyStatus: (id: string) =>
		host.call<{
			finished: boolean;
			ok: boolean;
			cancelled: boolean;
			nodes: number;
			bytes: number;
		}>('nuci.filemanager', 'copy_status', { id }),
	copyCancel: (id: string) => host.call('nuci.filemanager', 'copy_cancel', { id }),
	list: (path: string, cursor = '') =>
		host.call<Listing>('nuci.filemanager', 'list', { path, cursor }),
	stat: (path: string) => host.call<FileInfo>('nuci.filemanager', 'stat', { path }),
	read: (path: string, offset: number, revision: string) =>
		host.call<{ data: string; offset: number; size: number; done: boolean }>(
			'nuci.filemanager',
			'read',
			{ path, offset, length: CHUNK, revision },
		),
	begin: (path: string, size: number, replace: boolean, mode: string) =>
		host.call<{ id: string; path: string; offset: number; size: number }>(
			'nuci.filemanager',
			'upload_begin',
			{ path, size, replace, mode },
		),
	chunk: (id: string, offset: number, data: string) =>
		host.call<{ offset: number }>('nuci.filemanager', 'upload_chunk', { id, offset, data }),
	finish: (id: string) =>
		host.call<{ path: string; size: number }>('nuci.filemanager', 'upload_finish', { id }),
	abort: (id: string) => host.call('nuci.filemanager', 'upload_abort', { id }),
	remove: (path: string, revision: string) =>
		host.call('nuci.filemanager', 'remove', { path, revision }),
	mkdir: (path: string) => host.call('nuci.filemanager', 'mkdir', { path }),
	rename: (path: string, to: string, revision: string) =>
		host.call('nuci.filemanager', 'rename', { path, to, revision }),
});
export function base64(bytes: Uint8Array): string {
	let s = '';
	for (const v of bytes) s += String.fromCharCode(v);
	return btoa(s);
}
export function decode(value: string): Uint8Array {
	const s = atob(value);
	return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
