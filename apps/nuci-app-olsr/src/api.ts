// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

/** Name of the daemon's init script and of its uci configuration. */
export type Target = 'olsrd' | 'olsrd6';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface DaemonState {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	/** Port of the jsoninfo plugin. */
	port: number;
	/** The jsoninfo plugin is configured. */
	jsoninfo: boolean;
}

export interface Status {
	v4: DaemonState;
	v6: DaemonState;
	has_ipip: boolean;
	plugins: string[];
	networks: string[];
	job: Job;
}

export interface OlsrInterface {
	name: string;
	up: boolean;
	address: string;
	/** Only meaningful for IPv4. */
	netmask: string;
	mtu: number | null;
	mode: string;
}

export interface OlsrLink {
	local: string;
	remote: string;
	lq: number | null;
	nlq: number | null;
	etx: number | null;
}

export interface OlsrRoute {
	destination: string;
	gateway: string;
	hops: number | null;
	etx: number | null;
	interface: string;
}

export interface Snapshot {
	interfaces: OlsrInterface[];
	links: OlsrLink[];
	routes: OlsrRoute[];
	hna: { destination: string; gateway: string }[];
	mid: { address: string; aliases: string[] }[];
	topology: {
		destination: string;
		last_hop: string;
		lq: number | null;
		nlq: number | null;
		etx: number | null;
	}[];
	/** Some tables were longer than the limit. */
	truncated: boolean;
}

export interface Info {
	v4: Snapshot | null;
	v6: Snapshot | null;
	/** Host names from the nameservice plugin, by address. */
	hosts: Record<string, string>;
}

export const olsrApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.olsr', 'status'),
	info: () => host.call<Info>('nuci.olsr', 'info'),
	service: (target: Target, action: ServiceAction) =>
		host.call<Job>('nuci.olsr', 'service', { target, action }),
});
