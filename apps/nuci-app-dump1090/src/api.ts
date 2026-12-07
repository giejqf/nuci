// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Aircraft {
	hex: string;
	flight: string;
	squawk: string;
	altitude: number | null;
	ground: boolean;
	speed: number | null;
	track: number | null;
	lat: number | null;
	lon: number | null;
	messages: number | null;
	seen: number | null;
	rssi: number | null;
	category: string;
	emergency: string;
}
export interface Instance {
	name: string;
	disabled: boolean;
	available: boolean;
	updated?: number | null;
	messages?: number | null;
	aircraft: Aircraft[];
	receiver: {
		version: string;
		refresh: number | null;
		lat: number | null;
		lon: number | null;
	} | null;
	stats: Record<string, unknown> | null;
	stale?: boolean;
	truncated: boolean;
}
export interface Status {
	running: boolean;
	running_instances: number;
	boot: boolean;
	config_valid: boolean;
	instances: Instance[];
	job: { running: boolean; rc: number | null };
}
export const dump1090Api = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.dump1090', 'status'),
	service: (action: Action) => host.call('nuci.dump1090', 'service', { action }),
	report: () => host.call<{ text: string; truncated: boolean }>('nuci.dump1090', 'report'),
});
