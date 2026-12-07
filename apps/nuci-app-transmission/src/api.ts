// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type TransmissionAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface TransmissionJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface TransmissionStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	web_installed: boolean;
	rpc_port: number;
	job: TransmissionJob;
}

export const transmissionApi = (host: HostContext) => ({
	status: () => host.call<TransmissionStatus>('nuci.transmission', 'status', {}),
	service: (action: TransmissionAction) =>
		host.call<TransmissionJob>('nuci.transmission', 'service', { action }),
});
