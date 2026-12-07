// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface Status {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	log_file: string;
	job: Job;
}

export interface LogResult {
	path: string;
	lines: string[];
	truncated: boolean;
}

export const privoxyApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.privoxy', 'status'),
	log: () => host.call<LogResult>('nuci.privoxy', 'log'),
	service: (action: Action) => host.call<Job>('nuci.privoxy', 'service', { action }),
});
