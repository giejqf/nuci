// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface UdpxyInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface UdpxyJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface UdpxyStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: UdpxyInstanceStatus[];
	job: UdpxyJob;
}

export type UdpxyAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<UdpxyStatus> {
	return host.call<UdpxyStatus>('nuci.udpxy', 'status');
}

export function runService(
	host: HostContext,
	action: UdpxyAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.udpxy', 'service', { action });
}
