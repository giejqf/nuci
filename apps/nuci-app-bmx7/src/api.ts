// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';
export type Cell = string | number | null;
export interface Row {
	[key: string]: Cell;
}
export interface Job {
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Status {
	info: Row;
	interfaces: Row[];
	links: Row[];
	originators: Row[];
	routes: Row[];
	sampled: number | null;
	running: boolean;
	available: boolean;
	boot: boolean;
	json_configured: boolean;
	runtime: string | null;
	devices: string[];
	config_valid: boolean;
	truncated: boolean;
	job: Job;
}
export interface Report {
	text: string;
	truncated: boolean;
}
export const bmx7Api = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.bmx7', 'status'),
	service: (action: Action) => host.call<Job>('nuci.bmx7', 'service', { action }),
	report: () => host.call<Report>('nuci.bmx7', 'report'),
});
