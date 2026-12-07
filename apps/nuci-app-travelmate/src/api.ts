// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type TravelmateAction = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export interface TravelmateJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface TravelmateStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	runtime: Record<string, string> | null;
	job: TravelmateJob;
}

export interface TravelmateLog {
	lines: string[];
}

export const travelmateApi = (host: HostContext) => ({
	status: () => host.call<TravelmateStatus>('nuci.travelmate', 'status', {}),
	log: () => host.call<TravelmateLog>('nuci.travelmate', 'log', {}),
	setup: (iface: string, zone: string, metric: string) =>
		host.call<TravelmateJob>('nuci.travelmate', 'setup', { iface, zone, metric }),
	service: (action: TravelmateAction) =>
		host.call<TravelmateJob>('nuci.travelmate', 'service', { action }),
});
