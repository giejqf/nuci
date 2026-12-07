// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Status {
	running: boolean;
	boot: boolean;
	config_valid: boolean;
	job: { running: boolean; rc?: number | null };
}
export const cloudflaredApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.cloudflared', 'status'),
	service: (action: Action) => host.call('nuci.cloudflared', 'service', { action }),
});
