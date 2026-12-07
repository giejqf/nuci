// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface Issue {
	id: string;
	field: string;
	code: string;
}

export interface Status {
	running: boolean;
	pid: number | null;
	present: boolean;
	native_running: boolean;
	foreign: boolean;
	managed: boolean;
	boot: boolean;
	config_mode: 'uci' | 'stock';
	config_file: string;
	stock_conf_exists: boolean;
	issues: Issue[];
	addresses: string[];
	job: Job;
}

export const mosquittoApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.mosquitto', 'status'),
	service: (action: Action) => host.call<Job>('nuci.mosquitto', 'service', { action }),
});
