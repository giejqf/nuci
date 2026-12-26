// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export type TailscaleOp = 'up' | 'down' | 'logout';

export interface TailscalePeer {
	id: string;
	hostname: string;
	ips: string[];
	os: string;
	online: boolean;
	/** Current direct address; empty while idle or relayed. */
	address: string;
	/** Code of the relay region. */
	relay: string;
	exit_node_option: boolean;
	tx_bytes: number;
	rx_bytes: number;
	last_seen: string;
}

export interface TailscalePrefs {
	accept_routes: boolean;
	advertise_exit_node: boolean;
	advertise_routes: string[];
	/** '', 'auto:any' or the device's Tailscale address. */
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
	rc?: number | null;
	/** What a failed CLI command said. */
	error?: string;
}

export interface TailscaleStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	backend_state: string;
	version: string;
	tun: boolean;
	ips: string[];
	tailnet: string;
	login_pending: boolean;
	health: string[];
	/** Online first, at most 128. */
	peers: TailscalePeer[];
	peer_count: number;
	/** null while the daemon does not answer. */
	prefs: TailscalePrefs | null;
	/** Service actions. */
	job: TailscaleJob;
	/** Connection and preference changes. */
	cli: TailscaleJob;
}

const OBJECT = 'nuci.tailscale-community';

export const tailscaleApi = (host: HostContext) => ({
	status: () => host.call<TailscaleStatus>(OBJECT, 'status'),
	loginUrl: () => host.call<{ url: string }>(OBJECT, 'login_url'),
	applyPrefs: (changes: Partial<TailscalePrefs>) =>
		host.call<TailscaleJob>(OBJECT, 'apply_prefs', changes),
	action: (op: TailscaleOp) => host.call<TailscaleJob>(OBJECT, 'action', { op }),
	service: (action: ServiceAction) => host.call<TailscaleJob>(OBJECT, 'service', { action }),
});
