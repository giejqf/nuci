// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface WatchcatInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface WatchcatJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface WatchcatStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: WatchcatInstanceStatus[];
	job: WatchcatJob;
}

export type WatchcatAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<WatchcatStatus> {
	return host.call<WatchcatStatus>('nuci.watchcat', 'status');
}

export function runService(
	host: HostContext,
	action: WatchcatAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.watchcat', 'service', { action });
}
