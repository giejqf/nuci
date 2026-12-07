// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export type ReportKind = 'system' | 'config' | 'session' | 'log';
export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Instance {
	name: string;
	running: boolean;
	configured_enabled: boolean;
	directory_exists: boolean;
	rpc_port: string;
	rpc_secure: boolean;
}
export interface Status {
	instances: Instance[];
	truncated: boolean;
	enabled: boolean;
	config_valid: boolean;
	job: Job;
}
export interface Report {
	exists: boolean;
	text: string;
	truncated: boolean;
	redacted: boolean;
}
export const aria2Api = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.aria2', 'status'),
	service: (action: Action) => host.call<Job>('nuci.aria2', 'service', { action }),
	report: (instance: string, kind: ReportKind) =>
		host.call<Report>('nuci.aria2', 'report', { instance, kind }),
});
