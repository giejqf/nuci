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
	active_proxies: string[];
	networks: string[];
	job: Job;
}

export const omcproxyApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.omcproxy', 'status'),
	service: (action: Action) => host.call<Job>('nuci.omcproxy', 'service', { action }),
});
