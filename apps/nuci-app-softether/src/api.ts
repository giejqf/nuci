// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface SoftEtherNic {
	name: string;
	status: string;
	mac: string;
	version: string;
}

export interface SoftEtherAccount {
	name: string;
	status: string;
	server: string;
	hub: string;
	nic: string;
}

export interface SoftEtherDetails {
	name: string;
	details: { key: string; value: string }[];
	code: number;
}

export interface SoftEtherJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface SoftEtherStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	nics: SoftEtherNic[];
	accounts: SoftEtherAccount[];
	/** The client answered vpncmd; false while it starts. */
	answered: boolean;
	job: SoftEtherJob;
}

/** `code`: vpncmd's error code, 0 for success. */
export interface SoftEtherResult {
	name: string;
	code: number;
}

export const softEtherApi = (host: HostContext) => ({
	status: () => host.call<SoftEtherStatus>('nuci.softether', 'status'),
	account: (name: string) => host.call<SoftEtherDetails>('nuci.softether', 'account', { name }),
	createNic: (name: string) =>
		host.call<SoftEtherResult>('nuci.softether', 'nic_create', { name }),
	deleteNic: (name: string) =>
		host.call<SoftEtherResult>('nuci.softether', 'nic_delete', { name }),
	service: (action: ServiceAction) =>
		host.call<SoftEtherJob>('nuci.softether', 'service', { action }),
});
