// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface SoftEtherNic {
	name: string;
	status: string;
	mac: string;
	version: string;
}

export interface SoftEtherDetail {
	key: string;
	value: string;
}

export interface SoftEtherAccount {
	name: string;
	status: string;
	server: string;
	hub: string;
	nic: string;
	details: SoftEtherDetail[];
}

export interface SoftEtherJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface SoftEtherStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	nics: SoftEtherNic[];
	accounts: SoftEtherAccount[];
	job: SoftEtherJob;
}

export interface SoftEtherNicResult {
	ok: boolean;
	name: string;
	error?: string;
}

export type ServiceAction = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<SoftEtherStatus> {
	return host.call<SoftEtherStatus>('nuci.softether', 'status', {});
}

export function createNic(host: HostContext, name: string): Promise<SoftEtherNicResult> {
	return host.call<SoftEtherNicResult>('nuci.softether', 'nic_create', { name });
}

export function deleteNic(host: HostContext, name: string): Promise<SoftEtherNicResult> {
	return host.call<SoftEtherNicResult>('nuci.softether', 'nic_delete', { name });
}

export function runService(host: HostContext, action: ServiceAction): Promise<SoftEtherJob> {
	return host.call<SoftEtherJob>('nuci.softether', 'service', { action });
}
