// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type SshTunnelAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface SshTunnelInstance {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface SshKeyEntry {
	name: string;
	path: string;
	public_key: string;
}

export interface KnownHostEntry {
	host: string;
	key: string;
}

export interface SshTunnelJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface SshTunnelStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: SshTunnelInstance[];
	has_ssh_keygen: boolean;
	has_dropbearkey: boolean;
	keys: SshKeyEntry[];
	known_hosts: KnownHostEntry[];
	job: SshTunnelJob;
}

export interface GenerateKeyResult {
	ok: boolean;
	name: string;
	path: string;
	public_key: string;
	error?: string;
}

export const sshtunnelApi = (host: HostContext) => ({
	status: () => host.call<SshTunnelStatus>('nuci.sshtunnel', 'status', {}),
	generateKey: (name: string) =>
		host.call<GenerateKeyResult>('nuci.sshtunnel', 'generate_key', { name }),
	service: (action: SshTunnelAction) =>
		host.call<SshTunnelJob>('nuci.sshtunnel', 'service', { action }),
});
