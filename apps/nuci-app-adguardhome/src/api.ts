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
	running: boolean;
	enabled: boolean;
	job: Job;
}
export const adguardhomeApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.adguardhome', 'status'),
	service: (action: Action) => host.call<Job>('nuci.adguardhome', 'service', { action }),
});
