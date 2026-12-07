// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface InstanceInfo {
	name: string;
	running: boolean;
	pid: number | null;
	command: string[];
}

export interface AddressInfo {
	address: string;
	iface: string;
}

export interface Status {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: InstanceInfo[];
	devices: string[];
	addresses: AddressInfo[];
	job: Job;
}

export const p910ndApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.p910nd', 'status'),
	service: (action: Action) => host.call<Job>('nuci.p910nd', 'service', { action }),
});
