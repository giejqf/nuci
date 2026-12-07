// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type TorAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';
export type TorTarget = 'tor' | 'tor-hs';

export interface OnionServiceInfo {
	name: string;
	hostname: string;
}

export interface TorJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface TorStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	onion_services: OnionServiceInfo[];
	job: TorJob;
}

export interface TorCustomFile {
	path: string;
	content: string;
	exists: boolean;
}

export interface TorWriteResult {
	ok: boolean;
	path: string;
	bytes: number;
}

export const torApi = (host: HostContext) => ({
	status: () => host.call<TorStatus>('nuci.tor', 'status', {}),
	getCustom: () => host.call<TorCustomFile>('nuci.tor', 'get_custom', {}),
	writeCustom: (content: string) =>
		host.call<TorWriteResult>('nuci.tor', 'write_custom', { content }),
	service: (action: TorAction, target: TorTarget = 'tor') =>
		host.call<TorJob>('nuci.tor', 'service', { action, target }),
});
