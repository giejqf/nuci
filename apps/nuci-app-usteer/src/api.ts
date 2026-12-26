// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface UsteerJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface UsteerApInfo {
	bssid?: string;
	ssid?: string;
	freq?: number;
	n_assoc?: number;
	max_assoc?: number;
	noise?: number;
	load?: number;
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
	/** usteerd answers on ubus. */
	ubus_available: boolean;
	instances: { name: string; running: boolean; pid: number | null }[];
	remote_hosts: Record<string, { id?: number }>;
	local_info: Record<string, UsteerApInfo>;
	remote_info: Record<string, UsteerApInfo>;
	clients: Record<string, Record<string, UsteerClientNode>>;
	/** More access points or clients exist than are listed. */
	truncated: boolean;
	active_config: Record<string, unknown>;
	job: UsteerJob;
}

export const usteerApi = (host: HostContext) => ({
	status: () => host.call<UsteerStatus>('nuci.usteer', 'status'),
	service: (action: ServiceAction) => host.call<UsteerJob>('nuci.usteer', 'service', { action }),
});
