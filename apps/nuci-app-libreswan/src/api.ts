// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Binding {
	name: string;
	proto: string;
	ikey?: string;
	okey?: string;
	ifid?: string;
}
export interface Status {
	running: boolean;
	pid: number | null;
	native_running: boolean;
	managed: boolean;
	boot: boolean;
	issues: { id: string; field: string; code: string }[];
	tunnels: {
		name: string;
		id: string;
		phase1: boolean;
		phase2: boolean;
		connected: boolean;
		tx: number;
		rx: number;
		uptime: number;
		right: string;
		leftsubnets: string[];
		rightsubnets: string[];
		mode: string;
	}[];
	truncated: boolean;
	networks: string[];
	bindings: Binding[];
	job: { running: boolean; rc?: number | null };
}
export const libreswanApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.libreswan', 'status'),
	service: (action: Action) => host.call('nuci.libreswan', 'service', { action }),
	tunnel: (id: string, action: 'up' | 'down') =>
		host.call('nuci.libreswan', 'tunnel', { id, action }),
});
