// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export interface Status {
	leds: {
		name: string;
		active: string;
		triggers: string[];
		brightness: number | null;
		port_mask: string | null;
		speed_mask: string | null;
		mode: string | null;
	}[];
	profiles: { id: string; available: boolean }[];
	issues: { id: string; field: string }[];
	job: { running: boolean; rc?: number | null };
}
export const switchledApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.switch-leds', 'status'),
	apply: () => host.call('nuci.switch-leds', 'apply'),
});
