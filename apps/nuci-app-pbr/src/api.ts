// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.pbr (AGENTS.md rule 5; fixture: docs/ubus-contracts/nuci.pbr.json).

import type { HostContext } from '@nuci/app-sdk';

export interface Gateway {
	name: string;
	device_ipv4: string;
	gateway_ipv4: string;
	device_ipv6: string;
	gateway_ipv6: string;
	/** The uplink that carries traffic no policy matches. */
	default: boolean;
	table_id: string;
	mark: string;
	priority: string;
}
/** An error or warning raised by the last run; `code` selects the message. */
export interface Message {
	code: string;
	info: string;
}
export interface Job {
	name: string;
	running: boolean;
	log?: string;
	rc?: number | null;
}
export interface Status {
	installed: boolean;
	version: string | null;
	/** pbr's own `enabled` option: the service refuses to start while it is off. */
	enabled: boolean;
	/** The init script is enabled (starts at boot). */
	boot: boolean;
	running: boolean;
	/** "strict" while only the policies' gateways may carry matching traffic. */
	mode: string | null;
	gateways: Gateway[];
	errors: Message[];
	warnings: Message[];
	/** Interfaces a policy can use as its target. */
	interfaces: string[];
	platform: { nft: boolean; dnsmasq: boolean; dnsmasq_nftset: boolean };
	job: Job;
}
export interface Report {
	output: string;
	truncated: boolean;
}
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export const pbrApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.pbr', 'status'),
	report: () => host.call<Report>('nuci.pbr', 'report'),
	service: (action: Action) => host.call<Job>('nuci.pbr', 'service', { action }),
});
