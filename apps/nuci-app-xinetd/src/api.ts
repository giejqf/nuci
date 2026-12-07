// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface XinetdInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface XinetdJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface XinetdStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: XinetdInstanceStatus[];
	job: XinetdJob;
}

export type XinetdAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<XinetdStatus> {
	return host.call<XinetdStatus>('nuci.xinetd', 'status');
}

export function runService(
	host: HostContext,
	action: XinetdAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.xinetd', 'service', { action });
}
