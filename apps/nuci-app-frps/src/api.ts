// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Status {
	running: boolean;
	enabled: boolean;
	job: Job;
}
export const frpsApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.frps', 'status'),
	service: (action: ServiceAction) => host.call<Job>('nuci.frps', 'service', { action }),
});
