// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type StrongSwanAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface StrongSwanChildSa {
	name: string;
	state: string;
	mode: string;
	protocol: string;
	local_ts: string[];
	remote_ts: string[];
	encr_alg: string;
	encr_keysize: string;
	bytes_in: number;
	bytes_out: number;
	life_time: number;
	install_time: number;
	rekey_time: number;
	spi_in: string;
	spi_out: string;
}

export interface StrongSwanSa {
	name: string;
	state: string;
	remote_host: string;
	version: string;
	established: number;
	reauth_time: number;
	children: StrongSwanChildSa[];
}

export interface StrongSwanJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface StrongSwanStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	version: { daemon: string; version: string } | null;
	stats: {
		uptime_running: string;
		uptime_since: string;
		ikesas_total: number;
		ikesas_half_open: number;
	} | null;
	sas: StrongSwanSa[];
	swanmon_errors: string[];
	job: StrongSwanJob;
}

export const strongswanApi = (host: HostContext) => ({
	status: () => host.call<StrongSwanStatus>('nuci.strongswan-swanctl', 'status', {}),
	service: (action: StrongSwanAction) =>
		host.call<StrongSwanJob>('nuci.strongswan-swanctl', 'service', { action }),
});
