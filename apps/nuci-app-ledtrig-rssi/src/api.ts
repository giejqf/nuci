// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Job {
	running: boolean;
	rc?: number | null;
}
export interface Status {
	running: boolean;
	boot: boolean;
	managed: boolean;
	instances: { id: string; pid: number | null; dev: string }[];
	legacy: { pid: number; dev: string; file: string }[];
	leds: { name: string; active: string; brightness: number | null; max: number | null }[];
	wireless: string[];
	eligible: number;
	issues: { id: string; field: string }[];
	job: Job;
}
export const rssiApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.rssi', 'status'),
	service: (action: Action) => host.call<Job>('nuci.rssi', 'service', { action }),
	quality: async (dev: string): Promise<number | null> => {
		try {
			const r = await host.call<{ quality?: number; quality_max?: number }>(
				'iwinfo',
				'info',
				{ device: dev },
			);
			return typeof r.quality === 'number' &&
				typeof r.quality_max === 'number' &&
				r.quality_max > 0
				? Math.floor((r.quality * 100) / r.quality_max)
				: null;
		} catch {
			return null;
		}
	},
});
