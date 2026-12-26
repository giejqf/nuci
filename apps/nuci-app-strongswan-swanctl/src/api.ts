// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface ChildSa {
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

export interface Sa {
	name: string;
	state: string;
	remote_host: string;
	remote_id: string;
	version: string;
	/** Seconds since the connection was set up. */
	established: number;
	reauth_time: number;
	children: ChildSa[];
}

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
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
	sas: Sa[];
	swanmon_errors: string[];
	/** Errors and warnings of the last action about the configuration. */
	messages: string[];
	networks: string[];
	/** Installed crypto plugins, e.g. "gcm". */
	plugins: string[];
	job: Job;
}

export const strongswanApi = (host: HostContext) => ({
	status: () => host.call<StrongSwanStatus>('nuci.strongswan-swanctl', 'status', {}),
	service: (action: ServiceAction) =>
		host.call<Job>('nuci.strongswan-swanctl', 'service', { action }),
});
