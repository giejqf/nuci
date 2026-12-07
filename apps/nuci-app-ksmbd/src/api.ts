// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Job {
	running: boolean;
	rc?: number | null;
}
export interface Status {
	running: boolean;
	pid: number | null;
	boot: boolean;
	module_loaded: boolean;
	custom: boolean;
	errors: { id: string; field: string }[];
	networks: string[];
	accounts: string[];
	shares: { id: string; name: string; path: string; exists: boolean }[];
	job: Job;
}
export interface Info {
	version: string;
	kernel: string;
	module_version: string;
	mounts: { path: string; type: string }[];
}
export interface Template {
	text: string;
	revision: string;
}
export const ksmbdApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.ksmbd', 'status'),
	info: () => host.call<Info>('nuci.ksmbd', 'info'),
	service: (action: Action) => host.call<Job>('nuci.ksmbd', 'service', { action }),
	templateGet: () => host.call<Template>('nuci.ksmbd', 'template_get'),
	templateSet: (text: string, revision: string) =>
		host.call<Template>('nuci.ksmbd', 'template_set', { text, revision }),
});
