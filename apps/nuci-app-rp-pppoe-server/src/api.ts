// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface PppoeJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface PppoeStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	/** Running pppoe-server processes, one per enabled entry. */
	instances: number;
	/** Logical networks (uci network interfaces). */
	networks: string[];
	job: PppoeJob;
}

export const pppoeApi = (host: HostContext) => ({
	status: () => host.call<PppoeStatus>('nuci.rp-pppoe-server', 'status'),
	service: (action: ServiceAction) =>
		host.call<PppoeJob>('nuci.rp-pppoe-server', 'service', { action }),
});
