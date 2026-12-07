// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Target = 'server' | 'monitor' | 'cgi';
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface UpsTelemetry {
	name: string;
	target: string;
	online: boolean;
	data: Record<string, string>;
}

export interface Status {
	server: {
		running: boolean;
		enabled: boolean;
		instances: Record<string, { running: boolean; pid: number | null }>;
	};
	monitor: {
		running: boolean;
		enabled: boolean;
		pid: number | null;
	};
	cgi: {
		enabled: boolean;
	};
	drivers: string[];
	ssl: {
		upsd: boolean;
		upsmon: boolean;
	};
	ups: UpsTelemetry[];
	job: Job;
}

export const nutApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.nut', 'status'),
	service: (target: Target, action: Action) =>
		host.call<Job>('nuci.nut', 'service', { target, action }),
});
