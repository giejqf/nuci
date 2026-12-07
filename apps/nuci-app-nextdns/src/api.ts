// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface Status {
	enabled: boolean;
	running: boolean;
	pid: number | null;
	job: Job;
}

export interface LogResult {
	lines: string[];
	truncated: boolean;
}

export const nextdnsApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.nextdns', 'status'),
	log: () => host.call<LogResult>('nuci.nextdns', 'log'),
	service: (action: Action) => host.call<Job>('nuci.nextdns', 'service', { action }),
});
