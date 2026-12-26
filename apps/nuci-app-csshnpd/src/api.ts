// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface Instance {
	name: string;
	atsign: string;
	device: string;
	enabled: boolean;
	running: boolean;
	has_keys: boolean;
	enroll_ready: boolean;
}
export interface Status {
	instances: Instance[];
	boot: boolean;
	/** Whether every enabled instance can start with the applied settings. */
	config_valid: boolean;
	/** The daemon runs with other settings than the applied ones. */
	restart_needed: boolean;
	job: { running: boolean; rc?: number | null };
	/** The last enrollment, of the instance `section`. */
	enrollment: { running: boolean; rc?: number | null; section: string | null };
}

export const csshnpdApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.csshnpd', 'status'),
	service: (action: ServiceAction) => host.call('nuci.csshnpd', 'service', { action }),
	enroll: (section: string) => host.call('nuci.csshnpd', 'enroll', { section }),
});
