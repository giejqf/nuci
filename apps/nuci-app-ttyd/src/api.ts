// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

import type { ServiceAction } from '@nuci/ui';

export interface Instance {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface Status {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: Instance[];
	job: Job;
}

export const ttydApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.ttyd', 'status', {}),
	service: (action: ServiceAction) => host.call<Job>('nuci.ttyd', 'service', { action }),
});
