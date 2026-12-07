// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'reload' | 'stop' | 'enable' | 'disable';
export interface Job {
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Counter {
	packets: number;
	bytes: number;
}
export interface Status {
	active: boolean;
	match: string[];
	nomatch: string[];
	devices: string[];
	priority: number | null;
	counters: { dhcp: Counter; outgoing: Counter; incoming: Counter };
	truncated: boolean;
	boot: boolean;
	devices_available: string[];
	configured: boolean;
	sections: number;
	config_valid: boolean;
	job: Job;
}
export const bcp38Api = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.bcp38', 'status'),
	service: (action: Action) => host.call<Job>('nuci.bcp38', 'service', { action }),
});
