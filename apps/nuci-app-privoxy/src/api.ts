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
	/** null when the log directory is not one NuCI may read from. */
	log_file: string | null;
	job: Job;
}

export interface LogResult {
	path: string;
	lines: string[];
	truncated: boolean;
}

export const privoxyApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.privoxy', 'status'),
	log: () => host.call<LogResult>('nuci.privoxy', 'log'),
	service: (action: ServiceAction) => host.call<Job>('nuci.privoxy', 'service', { action }),
});
