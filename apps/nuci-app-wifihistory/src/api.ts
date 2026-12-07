// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface WifiHistoryInstance {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface WifiHistoryJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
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
	instances: WifiHistoryInstance[];
	history: WifiStationRecord[];
	job: WifiHistoryJob;
}

export type WifiHistoryAction = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<WifiHistoryStatus> {
	return host.call<WifiHistoryStatus>('nuci.wifihistory', 'status');
}

export function triggerPoll(
	host: HostContext,
): Promise<{ ok: boolean; history: WifiStationRecord[] }> {
	return host.call<{ ok: boolean; history: WifiStationRecord[] }>('nuci.wifihistory', 'poll');
}

export function clearHistory(host: HostContext): Promise<{ ok: boolean }> {
	return host.call<{ ok: boolean }>('nuci.wifihistory', 'clear');
}

export function runService(
	host: HostContext,
	action: WifiHistoryAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.wifihistory', 'service', { action });
}
