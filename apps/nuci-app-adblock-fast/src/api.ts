// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export interface Job {
	name: string;
	running: boolean;
	command?: string;
	rc?: number | null;
	log?: string;
}
/** An error or a warning of the last run; `info` depends on the code. */
export interface Note {
	code: string;
	info: string;
}
export interface Status {
	errors: Note[];
	warnings: Note[];
	state: string | null;
	message: string;
	entries: number | null;
	backend: string | null;
	version: string | null;
	enabled: boolean;
	job: Job;
	check: Job;
}
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable' | 'pause';
export const adblockFastApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.adblock-fast', 'status'),
	service: (action: Action, timeout = 60) =>
		host.call<Job>('nuci.adblock-fast', 'service', { action, timeout }),
	check: (domain: string) => host.call<Job>('nuci.adblock-fast', 'check', { domain }),
});
