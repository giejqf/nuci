// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type SambaAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface SambaJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface SambaStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	version: string | null;
	has_nmbd: boolean;
	has_ad_dc: boolean;
	has_winbind: boolean;
	custom_smb_conf: boolean;
	networks: string[];
	job: SambaJob;
}

export interface SambaTemplate {
	path: string;
	content: string;
	size: number;
	truncated: boolean;
}

export const samba4Api = (host: HostContext) => ({
	status: () => host.call<SambaStatus>('nuci.samba4', 'status'),
	template: () => host.call<SambaTemplate>('nuci.samba4', 'template'),
	writeTemplate: (content: string) =>
		host.call<{ ok: boolean; size: number }>('nuci.samba4', 'write_template', { content }),
	service: (action: SambaAction) => host.call<SambaJob>('nuci.samba4', 'service', { action }),
});
