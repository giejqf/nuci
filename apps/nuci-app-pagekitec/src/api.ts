// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export type RuntimeState =
	'startup' | 'connecting' | 'updating_dns' | 'flying' | 'problems' | 'rejected' | 'no_network';

export interface RuntimeSummary {
	state: RuntimeState;
	/** Seconds since the epoch. */
	updated: number | null;
}

export interface Status {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	runtime: RuntimeSummary | null;
	job: Job;
}

export const pagekitecApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.pagekitec', 'status'),
	service: (action: ServiceAction) => host.call<Job>('nuci.pagekitec', 'service', { action }),
});
