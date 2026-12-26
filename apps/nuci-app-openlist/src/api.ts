// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}
export interface Status {
	listener: { http: string; https: string; force_https: boolean };
	running: boolean;
	enabled: boolean;
	/** The option the init script checks before it starts anything. */
	allowed: boolean;
	job: Job;
}
export interface Setup {
	/** An administrator account exists; null when OpenList could not be asked. */
	initialized: boolean | null;
}
export interface Log {
	exists: boolean;
	text: string;
	truncated: boolean;
}

export const openlistApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.openlist', 'status'),
	setup: () => host.call<Setup>('nuci.openlist', 'setup'),
	log: () => host.call<Log>('nuci.openlist', 'log'),
	service: (action: ServiceAction) => host.call<Job>('nuci.openlist', 'service', { action }),
});
