// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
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
	config_valid: boolean;
	job: { running: boolean; rc?: number | null };
	enrollment: { running: boolean; rc?: number | null };
}
export const csshnpdApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.csshnpd', 'status'),
	service: (action: Action) => host.call('nuci.csshnpd', 'service', { action }),
	enroll: (section: string) => host.call('nuci.csshnpd', 'enroll', { section }),
});
