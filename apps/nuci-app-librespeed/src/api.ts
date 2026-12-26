// SPDX-License-Identifier: Apache-2.0
//
// The `librespeed` ubus object of librespeed-common (1.0.0-r9).

import type { HostContext } from '@nuci/app-sdk';

export const metrics = ['download_mbps', 'upload_mbps', 'ping_ms', 'jitter_ms'] as const;
export type Metric = (typeof metrics)[number];

export interface Entry extends Partial<Record<Metric | `${Metric}_${'min' | 'max'}`, number>> {
	epoch?: number;
	timestamp?: string;
	started?: number;
	finished?: number;
	interface?: string;
	server?: { id?: number; name?: string; url?: string };
	client?: { ip?: string; org?: string };
	family?: string;
	proto?: string;
	/** Tests behind one line of the daily archive. */
	samples?: number;
	bytes_sent?: number;
	bytes_received?: number;
	share?: string;
}

export interface History {
	resolution: 'raw' | '1d';
	entries: Entry[];
	/** Older entries were left out, the reply would have been too large. */
	truncated?: boolean;
}

export interface Failure {
	interface: string;
	error: string;
	finished: number;
}

export interface Status {
	running: boolean;
	interface?: string;
	phase?: string;
	pid?: number;
	started?: number;
	elapsed?: number;
	mbps?: number;
	progress?: number;
	last_finished?: number;
	last_error?: string;
	failures?: Failure[];
}

export interface Schedule {
	interval: string;
	days: string;
	hours: string;
	cron: string;
	next_runs: number[];
}

export interface Config {
	interface: string;
	server: string;
	scheme: string;
	server_list: string;
	/** The schedule of the main interface. */
	schedule: Schedule & { enabled: boolean };
	/** Every active schedule, one per interface. */
	schedules?: (Schedule & { interface: string })[];
	history: { enabled: boolean; path: string; retention: string };
}

export interface Links {
	/** Interfaces worth offering for a test. */
	links?: string[];
	/** Every logical interface and the link it uses. */
	interfaces?: Record<string, string>;
	down?: string[];
	error?: string;
}

export const librespeedApi = (host: HostContext) => ({
	status: () => host.call<Status>('librespeed', 'status'),
	result: () => host.call<Entry>('librespeed', 'result'),
	config: () => host.call<Config>('librespeed', 'config'),
	links: () => host.call<Links>('librespeed', 'links'),
	history: (from: number, to = 0) =>
		host.call<History>('librespeed', 'history', { from, to, limit: 5000 }),
	start: (iface: string) =>
		host.call<{ started?: boolean; error?: string }>('librespeed', 'start', {
			interface: iface,
		}),
	stop: () => host.call<{ stopped?: boolean; error?: string }>('librespeed', 'stop'),
});
