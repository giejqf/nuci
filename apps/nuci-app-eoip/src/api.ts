// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';
export interface Link {
	name: string;
	present: boolean;
	state: string;
	rx: number | null;
	tx: number | null;
	rx_bytes: number | null;
	tx_bytes: number | null;
}
export interface Tunnel {
	name: string;
	enabled: boolean;
	valid: boolean;
	id: string;
	destination: string;
	dynamic: boolean;
	device: Link | null;
	vlans: Link[];
}
export interface Status {
	running: boolean;
	controller_running: boolean;
	boot: boolean;
	tun_available: boolean;
	config_valid: boolean;
	tunnels: Tunnel[];
	job: { running: boolean; rc: number | null };
}
export interface Report {
	text: string;
	truncated: boolean;
}
export const eoipApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.eoip', 'status'),
	service: (action: ServiceAction) => host.call('nuci.eoip', 'service', { action }),
	report: () => host.call<Report>('nuci.eoip', 'report'),
});
