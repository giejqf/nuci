// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { Kind } from './validate';
export type Action =
	'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'ping' | 'reload-database';
export interface Job {
	command?: string;
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Service {
	id: Kind;
	running: boolean;
	boot: boolean;
	valid: boolean;
	pid: number | null;
}
export interface DatabaseFile {
	name: string;
	size: number;
	mtime: number;
}
export interface Status {
	services: Service[];
	databases: { directory: string | null; files: DatabaseFile[]; truncated: boolean };
	custom_only: boolean;
	job: Job;
	scan_job: Job;
	update_job: Job;
}
export interface Report {
	text: string;
	truncated: boolean;
}
export const clamavApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.clamav', 'status'),
	service: (service: Kind, action: Action) =>
		host.call<Job>('nuci.clamav', 'service', { service, action }),
	scan: (path: string) => host.call<Job>('nuci.clamav', 'scan', { path }),
	update: () => host.call<Job>('nuci.clamav', 'update'),
	report: (service: Kind, kind: 'config' | 'log') =>
		host.call<Report>('nuci.clamav', 'report', { service, kind }),
});

/** The service that a service job belongs to. */
export const jobKind = (job: Job): Kind =>
	/\/nuci-freshclam\b/.test(job.command ?? '')
		? 'freshclam'
		: /\/clamav-milter\b/.test(job.command ?? '')
			? 'clamav-milter'
			: 'clamav';
