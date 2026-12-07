// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Irq {
	id: number;
	counts: string[];
	name: string;
	affinity: string;
	effective: string;
}
export interface Status {
	running: boolean;
	pid: number | null;
	boot: boolean;
	enabled: boolean;
	cpus: number[];
	rows: Irq[];
	text: string;
	truncated: boolean;
	errors: { field: string; code: string }[];
	ignored: string[];
	job: { running: boolean; rc?: number | null };
}
export const irqbalanceApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.irqbalance', 'status'),
	service: (action: Action) => host.call('nuci.irqbalance', 'service', { action }),
});
