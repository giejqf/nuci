// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface XfrpcInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface XfrpcJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface XfrpcStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: XfrpcInstanceStatus[];
	generated_ini: string;
	job: XfrpcJob;
}

export type XfrpcAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<XfrpcStatus> {
	return host.call<XfrpcStatus>('nuci.xfrpc', 'status');
}

export function runService(
	host: HostContext,
	action: XfrpcAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.xfrpc', 'service', { action });
}
