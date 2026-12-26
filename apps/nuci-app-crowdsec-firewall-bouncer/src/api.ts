// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface Counter {
	family: string;
	name: string;
	/** Decimal strings: a 64-bit counter does not fit a JavaScript number. */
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

export const bouncerApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.crowdsec-bouncer', 'status'),
	service: (action: ServiceAction) => host.call('nuci.crowdsec-bouncer', 'service', { action }),
});
