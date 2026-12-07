// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export const fileRoles = [
	'server_auth',
	'client_auth',
	'pop_auth',
	'server_tls_key',
	'server_tls_certificate',
	'server_tls_verify',
	'client_tls_key',
	'client_tls_certificate',
	'client_tls_verify',
] as const;
export type FileRole = (typeof fileRoles)[number];
export interface FileMetadata {
	present: boolean;
	private: boolean;
	size: number | null;
}
export interface Queue {
	queued: number;
	failed: number;
	busy: number;
	bytes: number;
	truncated: boolean;
}
export interface Instance {
	name: string;
	enabled: boolean;
	mode: string;
	running: boolean;
	exit_code: number | null;
	config_valid: boolean;
	queue: Queue;
	files: Record<FileRole, FileMetadata>;
}
export interface Status {
	running: boolean;
	running_instances: number;
	boot: boolean;
	version: string;
	tls: boolean;
	config_valid: boolean;
	instances: Instance[];
	managed_files: number;
	job: { running: boolean; rc: number | null };
}
export const emailApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.email', 'status'),
	service: (action: Action) => host.call('nuci.email', 'service', { action }),
	upload: (section: string, role: FileRole, data: string) =>
		host.call<{ path: string; size: number }>('nuci.email', 'upload', { section, role, data }),
	prune: () => host.call<{ removed: number }>('nuci.email', 'prune_files'),
});
export function bytesBase64(bytes: Uint8Array): string {
	let text = '';
	for (const n of bytes) text += String.fromCharCode(n);
	return btoa(text);
}
