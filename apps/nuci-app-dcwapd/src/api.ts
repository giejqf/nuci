// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Status {
	running: boolean;
	boot: boolean;
	configured: boolean;
	config_valid: boolean;
	missing_bridges: string[];
	unexpected_files: string[];
	kernel_available: boolean;
	kernel: { filters: number; remaps: number; output: string; truncated: boolean };
	interfaces: string[];
	job: { running: boolean; rc?: number | null };
}
export interface Radio {
	interfaces?: { ifname?: string; section?: string; config?: { ssid?: string } }[];
}
export const dcwapdApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.dcwapd', 'status'),
	service: (action: Action) => host.call('nuci.dcwapd', 'service', { action }),
	wifi: () => host.call<Record<string, Radio>>('nuci.wifi', 'status'),
});
