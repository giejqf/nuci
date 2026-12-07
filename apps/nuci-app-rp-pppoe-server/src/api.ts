// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type PppoeTarget = 'server' | 'relay';
export type PppoeAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface DaemonState {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: number;
	pids: number[];
}

export interface PppoeJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface PppoeStatus {
	server: DaemonState;
	relay: DaemonState;
	networks: string[];
	job: PppoeJob;
}

export const pppoeApi = (host: HostContext) => ({
	status: () => host.call<PppoeStatus>('nuci.rp-pppoe-server', 'status'),
	service: (target: PppoeTarget, action: PppoeAction) =>
		host.call<PppoeJob>('nuci.rp-pppoe-server', 'service', { target, action }),
});
