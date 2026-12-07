// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface UsteerInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface UsteerJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface UsteerApInfo {
	bssid?: string;
	ssid?: string;
	freq?: number;
	n_assoc?: number;
	noise?: number;
	load?: number;
	max_assoc?: number;
	roam_events?: { source?: number; target?: number };
}

export interface UsteerClientNode {
	connected?: boolean;
	signal?: number;
}

export interface UsteerStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	ubus_available: boolean;
	instances: UsteerInstanceStatus[];
	remote_hosts: Record<string, { id?: number }>;
	local_info: Record<string, UsteerApInfo>;
	remote_info: Record<string, UsteerApInfo>;
	clients: Record<string, Record<string, UsteerClientNode>>;
	active_config: Record<string, unknown>;
	job: UsteerJob;
}

export type UsteerAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<UsteerStatus> {
	return host.call<UsteerStatus>('nuci.usteer', 'status');
}

export function runService(
	host: HostContext,
	action: UsteerAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.usteer', 'service', { action });
}
