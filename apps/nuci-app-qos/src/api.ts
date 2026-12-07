// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface HostHint {
	ip: string;
	mac: string;
	hostname: string;
}

export interface Status {
	installed: boolean;
	enabled: boolean;
	active_qdiscs: string[];
	networks: string[];
	hosts: HostHint[];
	job: Job;
}

export const qosApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.qos', 'status'),
	service: (action: Action) => host.call<Job>('nuci.qos', 'service', { action }),
});
