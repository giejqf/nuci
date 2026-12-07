// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface WifiScheduleJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface WifiScheduleStatus {
	installed: boolean;
	has_wifi: boolean;
	has_iwinfo: boolean;
	enabled: boolean;
	detected_modules: string;
	cron_entries: string[];
	job: WifiScheduleJob;
}

export type WifiScheduleOp = 'start' | 'stop' | 'forcestop' | 'cron' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<WifiScheduleStatus> {
	return host.call<WifiScheduleStatus>('nuci.wifischedule', 'status');
}

export function runAction(
	host: HostContext,
	op: WifiScheduleOp,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.wifischedule', 'action', { op });
}
