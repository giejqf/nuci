// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Disk {
	name: string;
	rotational: boolean;
	removable: boolean;
	vendor: string;
	model: string;
	transport: string;
	sectors: string;
	supported: boolean;
	read_sectors: string;
	write_sectors: string;
}
export interface Profile {
	id: string;
	disk: string;
	enabled: boolean;
	seconds: number | null;
	effective: boolean;
	present: boolean;
}
export interface Status {
	running: boolean;
	boot: boolean;
	disks: Disk[];
	truncated: boolean;
	profiles: Profile[];
	errors: { id: string; field: string; code: string }[];
	job: { running: boolean; rc?: number | null };
}
export const hdIdleApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.hd-idle', 'status'),
	service: (action: Action) => host.call('nuci.hd-idle', 'service', { action }),
});
