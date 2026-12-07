// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type TinyproxyAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface TinyproxyStatRow {
	label: string;
	value: string;
}

export interface TinyproxyJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface TinyproxyStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	port: number;
	stats: TinyproxyStatRow[];
	job: TinyproxyJob;
}

export const tinyproxyApi = (host: HostContext) => ({
	status: () => host.call<TinyproxyStatus>('nuci.tinyproxy', 'status', {}),
	service: (action: TinyproxyAction) =>
		host.call<TinyproxyJob>('nuci.tinyproxy', 'service', { action }),
});
