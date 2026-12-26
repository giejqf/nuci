// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface XfrpcInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface XfrpcJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface XfrpcStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: XfrpcInstanceStatus[];
	generated_ini: string;
	job: XfrpcJob;
}

export function getStatus(host: HostContext): Promise<XfrpcStatus> {
	return host.call<XfrpcStatus>('nuci.xfrpc', 'status');
}

export function runService(
	host: HostContext,
	action: ServiceAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.xfrpc', 'service', { action });
}
