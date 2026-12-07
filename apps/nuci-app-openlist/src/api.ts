// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Status {
	listener: { http: string; https: string; force_https: boolean };
	running: boolean;
	enabled: boolean;
	job: Job;
}
export interface Log {
	exists: boolean;
	text: string;
	truncated: boolean;
}
export const openlistApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.openlist', 'status'),
	log: () => host.call<Log>('nuci.openlist', 'log'),
	service: (action: Action) => host.call<Job>('nuci.openlist', 'service', { action }),
});
