// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export type SshClient = 'openssh' | 'dropbear';

export interface SshTunnelInstance {
	/** The server's section name. */
	name: string;
	running: boolean;
	pid: number | null;
}

export interface SshKeyEntry {
	name: string;
	path: string;
	/** Which client reads the private key. */
	format: SshClient;
	public_key: string;
}

export interface KnownHostEntry {
	host: string;
	key: string;
}

export interface SshTunnelJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface SshTunnelStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: SshTunnelInstance[];
	client: SshClient | null;
	can_generate: boolean;
	keys: SshKeyEntry[];
	known_hosts: KnownHostEntry[];
	job: SshTunnelJob;
}

export interface GenerateKeyResult {
	ok: boolean;
	name: string;
	path: string;
	public_key: string;
	error?: 'exists' | 'no_tool' | 'failed';
}

export const sshtunnelApi = (host: HostContext) => ({
	status: () => host.call<SshTunnelStatus>('nuci.sshtunnel', 'status', {}),
	generateKey: (name: string) =>
		host.call<GenerateKeyResult>('nuci.sshtunnel', 'generate_key', { name }),
	service: (action: ServiceAction) =>
		host.call<SshTunnelJob>('nuci.sshtunnel', 'service', { action }),
});
