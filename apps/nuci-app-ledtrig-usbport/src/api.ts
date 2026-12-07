// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export interface Status {
	leds: {
		name: string;
		active: string;
		available: boolean;
		brightness: number | null;
		ports: Record<string, string>;
	}[];
	ports: { name: string; hub: string; port: number; connected: boolean; product: string }[];
	profiles: { id: string; available: boolean; missing: string[] }[];
	issues: { id: string; field: string }[];
	job: { running: boolean; rc?: number | null };
}
export const usbledApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.usb-leds', 'status'),
	apply: () => host.call('nuci.usb-leds', 'apply'),
});
