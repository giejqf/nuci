// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';
export interface Job {
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Instance {
	name: string;
	device: string;
	state: string;
	initial: string;
	event: number | null;
	sent: number | null;
	received: number | null;
	transition: number | null;
}
export interface Status {
	running: boolean;
	pid: number | null;
	boot: boolean;
	enabled: boolean;
	alternative: boolean;
	sync_available: boolean;
	issues: { section: string; field: string }[];
	instances: Instance[];
	groups: { name: string; state: string; event: number | null }[];
	snapshot_time: number | null;
	truncated: boolean;
	job: Job;
	snapshot_job: Job;
}
export interface FileData {
	/** Empty for a stored private key: the router never sends it back. */
	text: string;
	exists: boolean;
	revision: string;
	path: string;
}
export const keepalivedApi = (h: HostContext) => ({
	status: () => h.call<Status>('nuci.keepalived', 'status'),
	service: (action: Action) => h.call<Job>('nuci.keepalived', 'service', { action }),
	snapshot: () => h.call<Job>('nuci.keepalived', 'snapshot'),
	fileGet: (kind: string, name: string) =>
		kind === 'notification'
			? h.call<FileData>('nuci.keepalived', 'notification_get')
			: h.call<FileData>('nuci.keepalived', 'file_get', { kind, name }),
	fileSet: (kind: string, name: string, text: string, revision: string) =>
		h.call<FileData>('nuci.keepalived', 'file_set', { kind, name, text, revision }),
});
