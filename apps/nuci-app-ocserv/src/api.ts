// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface OcctlStatus {
	state: string;
	uptime: number;
	active_sessions: number;
	total_sessions: number;
	auth_failures: number;
	banned_ips: number;
}

export interface ActiveUser {
	id: number;
	username: string;
	group: string;
	vpn_ipv4: string;
	vpn_ipv6: string;
	remote_ip: string;
	device: string;
	/** Seconds since the epoch. */
	connected_at: number | null;
	cipher: string;
	status: string;
	/** Of the session's tunnel device: rx is what the client sent. */
	rx_bytes: number | null;
	tx_bytes: number | null;
}

export interface Status {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	has_ipv6: boolean;
	occtl: OcctlStatus | null;
	users: ActiveUser[];
	ca_pem: string;
	job: Job;
}

export interface TemplateResult {
	path: string;
	content: string;
	size: number;
	truncated: boolean;
}

export const ocservApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.ocserv', 'status'),
	template: () => host.call<TemplateResult>('nuci.ocserv', 'template'),
	writeTemplate: (content: string) =>
		host.call<{ ok: boolean; size: number }>('nuci.ocserv', 'write_template', { content }),
	service: (action: ServiceAction) => host.call<Job>('nuci.ocserv', 'service', { action }),
	disconnect: (id: number) =>
		host.call<{ ok: boolean; id: number }>('nuci.ocserv', 'disconnect', { id }),
	hashPassword: (username: string, password: string) =>
		host.call<{ hash: string }>('nuci.ocserv', 'hash_password', { username, password }),
});
