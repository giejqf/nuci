// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export type ReportKind = 'log' | 'statistics';
export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Report {
	exists: boolean;
	text: string;
	truncated: boolean;
}
export interface Domains extends Report {
	count: number | null;
}
export interface Status {
	/** The backend's init script exists. */
	installed: boolean;
	listen: string | null;
	running: boolean;
	enabled: boolean;
	job: Job;
	devices: string[];
	log_enabled: boolean;
	stat_enabled: boolean;
	statistics: { processed: number | null; errors: number | null; routes: (number | null)[] };
	host_routes: { rows: { device: string; address: string }[]; truncated: boolean };
}
export const antiblockApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.antiblock', 'status'),
	service: (action: Action) => host.call<Job>('nuci.antiblock', 'service', { action }),
	report: (kind: ReportKind) => host.call<Report>('nuci.antiblock', 'report', { kind }),
	domains: (name: string) => host.call<Domains>('nuci.antiblock', 'domains', { name }),
	writeDomains: (name: string, text: string) =>
		host.call<Domains>('nuci.antiblock', 'write_domains', { name, text }),
});
