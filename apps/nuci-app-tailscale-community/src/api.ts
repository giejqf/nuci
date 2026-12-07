// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type TailscaleServiceAction = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export type TailscaleOp = 'up' | 'down' | 'logout';

export interface TailscalePeer {
	id: string;
	hostname: string;
	ips: string[];
	os: string;
	online: boolean;
	endpoint: string;
	exit_node: boolean;
	exit_node_option: boolean;
	tx_bytes: number;
	rx_bytes: number;
	last_seen: string;
}

export interface TailscalePrefs {
	accept_routes: boolean;
	advertise_exit_node: boolean;
	advertise_routes: string[];
	exit_node: string;
	exit_node_allow_lan_access: boolean;
	shields_up: boolean;
	ssh: boolean;
	run_webclient: boolean;
	snat_subnet_routes: boolean;
	accept_dns: boolean;
}

export interface TailscaleJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface TailscaleStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	backend_state: string;
	version: string;
	tun: boolean;
	ipv4: string;
	ipv6: string;
	tailnet: string;
	auth_url: string;
	health: string[];
	peers: TailscalePeer[];
	prefs: TailscalePrefs;
	job: TailscaleJob;
}

export const tailscaleApi = (host: HostContext) => ({
	status: () => host.call<TailscaleStatus>('nuci.tailscale-community', 'status', {}),
	applyPrefs: (prefs: TailscalePrefs) =>
		host.call<TailscaleJob>('nuci.tailscale-community', 'apply_prefs', { ...prefs }),
	action: (op: TailscaleOp) =>
		host.call<TailscaleJob>('nuci.tailscale-community', 'action', { op }),
	service: (action: TailscaleServiceAction) =>
		host.call<TailscaleJob>('nuci.tailscale-community', 'service', { action }),
});
