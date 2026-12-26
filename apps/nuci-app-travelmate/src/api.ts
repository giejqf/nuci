// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';
import type { Runtime } from './travelmate';

export interface TravelmateJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface TravelmateStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	/** `trm_enabled`; without it, or without `iface`, a start ends at once. */
	active: boolean;
	iface: string;
	runtime: Runtime | null;
	/** Captive portal login scripts, /etc/travelmate/*.login. */
	scripts: string[];
	job: TravelmateJob;
}

/** What the core's `nuci.wifi scan` returns for each network. */
export interface ScanResult {
	ssid?: string;
	bssid: string;
	channel?: number;
	signal?: number;
	encryption?: { enabled: boolean; wpa?: number[]; authentication?: string[] };
}

export const travelmateApi = (host: HostContext) => ({
	status: () => host.call<TravelmateStatus>('nuci.travelmate', 'status', {}),
	log: async () => (await host.call<{ lines: string[] }>('nuci.travelmate', 'log', {})).lines,
	service: (action: ServiceAction) =>
		host.call<TravelmateJob>('nuci.travelmate', 'service', { action }),
	scan: async (radio: string) =>
		(await host.call<{ results: ScanResult[] }>('nuci.wifi', 'scan', { radio })).results,
});
