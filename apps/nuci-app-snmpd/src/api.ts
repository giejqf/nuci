// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type SnmpdAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface SnmpdJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface SnmpdStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	has_ssl_v3: boolean;
	mibs: string[];
	job: SnmpdJob;
}

export interface SnmpdMib {
	name: string;
	content: string;
	size: number;
	truncated: boolean;
}

export const snmpdApi = (host: HostContext) => ({
	status: () => host.call<SnmpdStatus>('nuci.snmpd', 'status'),
	mib: (name: string) => host.call<SnmpdMib>('nuci.snmpd', 'mib', { name }),
	service: (action: SnmpdAction) => host.call<SnmpdJob>('nuci.snmpd', 'service', { action }),
});
