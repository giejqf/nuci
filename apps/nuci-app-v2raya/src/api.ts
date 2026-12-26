// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface V2rayaInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface V2rayaJob {
	name: string;
	running: boolean;
	rc?: number | null;
	started?: number | null;
	finished?: number | null;
}

export interface V2rayaStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: V2rayaInstanceStatus[];
	job: V2rayaJob;
}

export interface V2rayaLog {
	exists: boolean;
	content: string;
}

export function getStatus(host: HostContext): Promise<V2rayaStatus> {
	return host.call<V2rayaStatus>('nuci.v2raya', 'status');
}

export function getLog(host: HostContext): Promise<V2rayaLog> {
	return host.call<V2rayaLog>('nuci.v2raya', 'log');
}

export function runService(
	host: HostContext,
	action: ServiceAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.v2raya', 'service', { action });
}
