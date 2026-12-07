// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export const metrics = ['download_mbps', 'upload_mbps', 'ping_ms', 'jitter_ms'] as const;
export type Metric = (typeof metrics)[number];
export interface Entry {
	epoch?: number;
	timestamp?: string;
	started?: number;
	finished?: number;
	interface?: string;
	server?: { id?: number; name?: string; url?: string };
	client?: { ip?: string; org?: string };
	family?: string;
	proto?: string;
	download_mbps?: number;
	upload_mbps?: number;
	ping_ms?: number;
	jitter_ms?: number;
	download_mbps_min?: number;
	download_mbps_max?: number;
	upload_mbps_min?: number;
	upload_mbps_max?: number;
	ping_ms_min?: number;
	ping_ms_max?: number;
	jitter_ms_min?: number;
	jitter_ms_max?: number;
	count?: number;
	bytes_sent?: number;
	bytes_received?: number;
	share?: string;
}
export interface History {
	resolution: 'raw' | '1d';
	entries: Entry[];
}
export interface Status {
	running: boolean;
	phase?: string;
	pid?: number;
	started?: number;
	elapsed?: number;
	mbps?: number;
	progress?: number;
	last_finished?: number;
	last_error?: string;
}
export interface Config {
	interface: string;
	server: string;
	scheme: string;
	server_list: string;
	schedule: {
		enabled: boolean;
		interval: string;
		days: string;
		hours: string;
		cron: string;
		next_runs: number[];
	};
	history: { enabled: boolean; path: string; retention: string };
}
export const librespeedApi = (host: HostContext) => ({
	status: () => host.call<Status>('librespeed', 'status'),
	result: () => host.call<Entry>('librespeed', 'result'),
	config: () => host.call<Config>('librespeed', 'config'),
	history: (from: number, to = 0) =>
		host.call<History>('librespeed', 'history', { from, to, limit: 5000 }),
	start: () => host.call<{ started?: boolean; error?: string }>('librespeed', 'start'),
	stop: () => host.call<{ stopped?: boolean; error?: string }>('librespeed', 'stop'),
	interfaces: () =>
		host.call<{ interface: { interface: string }[] }>('network.interface', 'dump'),
});
