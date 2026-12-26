// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface UstreamerInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
	device: string | null;
	port: string | null;
}

export interface UstreamerJob {
	name: string;
	running: boolean;
	rc?: number | null;
	started?: number | null;
	finished?: number | null;
}

export interface UstreamerStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	version: string;
	devices: string[];
	instances: UstreamerInstanceStatus[];
	job: UstreamerJob;
}

export function getStatus(host: HostContext): Promise<UstreamerStatus> {
	return host.call<UstreamerStatus>('nuci.ustreamer', 'status');
}

export function runService(
	host: HostContext,
	action: ServiceAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.ustreamer', 'service', { action });
}
