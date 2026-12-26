// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface OnionService {
	/** Name of its key directory (option Name). */
	name: string;
	hostname: string;
}

export interface TorJob {
	name: string;
	running: boolean;
	/** The last action and its arguments. */
	command?: string;
	rc?: number | null;
}

export interface TorStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	/** How Tor ended, when it is not running and was not stopped. */
	exit_code: number | null;
	/** Saved settings that the running Tor was not started with. */
	restart_needed: boolean;
	onion_services: OnionService[];
	/** Why Tor refused its configuration at the last start. */
	errors: string[];
	job: TorJob;
}

export interface TorCustomFile {
	path: string;
	content: string;
	exists: boolean;
	too_large: boolean;
}

export const torApi = (host: HostContext) => ({
	status: () => host.call<TorStatus>('nuci.tor', 'status'),
	getCustom: () => host.call<TorCustomFile>('nuci.tor', 'get_custom'),
	writeCustom: (content: string) =>
		host.call<{ ok: boolean; path: string; bytes: number }>('nuci.tor', 'write_custom', {
			content,
		}),
	service: (action: ServiceAction) => host.call<TorJob>('nuci.tor', 'service', { action }),
});
