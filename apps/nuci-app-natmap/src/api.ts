// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface InstanceStatus {
	running: boolean;
	pid: number | null;
	ip: string | null;
	port: number | null;
	inner_port: number | null;
	protocol: 'tcp' | 'udp' | null;
}

export interface Status {
	enabled: boolean;
	running: boolean;
	instances: Record<string, InstanceStatus>;
	interfaces: string[];
	job: Job;
}

export const natmapApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.natmap', 'status'),
	service: (action: Action) => host.call<Job>('nuci.natmap', 'service', { action }),
});
