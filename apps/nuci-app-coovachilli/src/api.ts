// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';
export interface Client {
	mac: string;
	ip: string;
	state: string;
	authenticated: boolean;
	username: string;
	session_time: number | null;
}
export interface Instance {
	id: string;
	running: boolean;
	disabled: boolean;
	clients: Client[];
	truncated: boolean;
}
export interface Status {
	running: boolean;
	boot: boolean;
	config_valid: boolean;
	instances: Instance[];
	job: { running: boolean; rc?: number | null };
}
export const coovachilliApi = (h: HostContext) => ({
	status: (id = '') => h.call<Status>('nuci.coovachilli', 'status', { id }),
	service: (action: Action) => h.call('nuci.coovachilli', 'service', { action }),
	client: (id: string, mac: string, action: 'authorize' | 'logout') =>
		h.call('nuci.coovachilli', 'client', { id, mac, action }),
});
