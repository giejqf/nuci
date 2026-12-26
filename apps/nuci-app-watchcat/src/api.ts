// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface WatchcatJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface WatchcatStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	/** One per rule that started: `watchcat_<section>`. */
	instances: { name: string; running: boolean; pid: number | null }[];
	job: WatchcatJob;
}

export const watchcatApi = (host: HostContext) => ({
	status: () => host.call<WatchcatStatus>('nuci.watchcat', 'status'),
	service: (action: ServiceAction) =>
		host.call<WatchcatJob>('nuci.watchcat', 'service', { action }),
});
