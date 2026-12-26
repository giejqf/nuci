// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'reboot' | 'freeze' | 'unfreeze' | 'destroy';
export interface Container {
	name: string;
	state: string;
}
export interface Job {
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Status {
	containers: Container[];
	storage: string | null;
	settings_valid: boolean;
	job: Job;
}
export interface Image {
	distribution: string;
	release: string;
	variant: string;
}
export interface Catalog extends Job {
	images: Image[];
}
export interface Configuration {
	text: string;
	revision: string;
}

export const lxcApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.lxc', 'status'),
	details: () => host.call<{ job: Job; catalog: Catalog }>('nuci.lxc', 'details'),
	catalog: () => host.call<Job>('nuci.lxc', 'catalog'),
	action: (name: string, action: Action) =>
		host.call<Job>('nuci.lxc', 'action', { name, action }),
	create: (name: string, image: Image) =>
		host.call<Job>('nuci.lxc', 'create', { name, ...image }),
	configGet: (name: string) => host.call<Configuration>('nuci.lxc', 'config_get', { name }),
	configSet: (name: string, text: string, revision: string) =>
		host.call<Configuration>('nuci.lxc', 'config_set', { name, text, revision }),
});
