// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Counter {
	family: string;
	name: string;
	packets: string;
	bytes: string;
}
export interface Status {
	running: boolean;
	boot: boolean;
	config_valid: boolean;
	sets: { family: string; name: string }[];
	counters: Counter[];
	truncated: boolean;
	job: { running: boolean; rc?: number | null };
}
export const bouncerApi = (h: HostContext) => ({
	status: () => h.call<Status>('nuci.crowdsec-bouncer', 'status'),
	service: (action: Action) => h.call('nuci.crowdsec-bouncer', 'service', { action }),
});
