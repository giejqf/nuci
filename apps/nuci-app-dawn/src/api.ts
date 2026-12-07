// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';
export interface Identity {
	ssid: string;
	bssid: string;
}
export interface Status {
	running: boolean;
	boot: boolean;
	config_valid: boolean;
	job: { running: boolean; rc?: number | null };
	truncated: boolean;
	aps: (Identity & {
		hostname: string;
		iface: string;
		channel: number;
		freq: number;
		utilization: number;
		stations: number;
		local: boolean;
	})[];
	clients: (Identity & { address: string; signal: number | null; rrm: string })[];
	probes: (Identity & {
		address: string;
		signal: number | null;
		score: number | null;
		freq: number;
		rcpi: number;
		rsni: number;
		rrm: string;
	})[];
}
export const dawnApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.dawn', 'status'),
	service: (action: Action) => host.call('nuci.dawn', 'service', { action }),
});
