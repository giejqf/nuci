// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Ser2netAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Ser2netJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface Ser2netStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	serial_devices: string[];
	leds: string[];
	/** The kernel can blink them (kmod-ledtrig-transient). */
	led_trigger: boolean;
	job: Ser2netJob;
}

export const ser2netApi = (host: HostContext) => ({
	status: () => host.call<Ser2netStatus>('nuci.ser2net', 'status'),
	service: (action: Ser2netAction) =>
		host.call<Ser2netJob>('nuci.ser2net', 'service', { action }),
});
