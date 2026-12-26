// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.pbr (AGENTS.md rule 5; fixture: docs/ubus-contracts/nuci.pbr.json).

import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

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
	command?: string;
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
	gateways: Gateway[];
	errors: Message[];
	warnings: Message[];
	/** Interfaces a policy can use as its target. */
	interfaces: string[];
	platform: { nft: boolean; dnsmasq: boolean; dnsmasq_nftset: boolean };
	job: Job;
}
export interface Report {
	/** The router is still writing it; `output` is empty until then. */
	running: boolean;
	output: string;
	truncated: boolean;
}
export const pbrApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.pbr', 'status'),
	report: (refresh: boolean) => host.call<Report>('nuci.pbr', 'report', { refresh }),
	service: (action: ServiceAction) => host.call<Job>('nuci.pbr', 'service', { action }),
});
