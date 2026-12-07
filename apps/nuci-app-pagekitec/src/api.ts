// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface RuntimeSummary {
	status_code: number | null;
	status_text: string;
	live_streams: number;
	live_frontends: number;
	live_kites: number;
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
	service: (action: Action) => host.call<Job>('nuci.pagekitec', 'service', { action }),
});
