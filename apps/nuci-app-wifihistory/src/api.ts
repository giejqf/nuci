// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface WifiHistoryJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface WifiStationRecord {
	mac: string;
	hostname: string;
	ipv4: string;
	network: string;
	ifname: string;
	connected: boolean;
	signal: number;
	noise: number;
	first_seen: number;
	last_seen: number;
}

export interface WifiHistoryStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	/** Last seen first, at most 500. */
	history: WifiStationRecord[];
	/** Service actions. */
	job: WifiHistoryJob;
	/** "Check now". */
	check: WifiHistoryJob;
}

const OBJECT = 'nuci.wifihistory';

export const wifiHistoryApi = (host: HostContext) => ({
	status: () => host.call<WifiHistoryStatus>(OBJECT, 'status'),
	poll: () => host.call<WifiHistoryJob>(OBJECT, 'poll'),
	clear: () => host.call<{ ok: boolean }>(OBJECT, 'clear'),
	service: (action: ServiceAction) => host.call<WifiHistoryJob>(OBJECT, 'service', { action }),
});
