// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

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
	exit_code: number | null;
	devices: string[];
	networks: string[];
	job: Job;
}

export const openwispApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.openwisp', 'status'),
	service: (action: ServiceAction) => host.call<Job>('nuci.openwisp', 'service', { action }),
});
