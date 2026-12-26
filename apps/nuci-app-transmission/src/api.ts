// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.transmission (fixture: docs/ubus-contracts/nuci.transmission.json).
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface TransmissionJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface TransmissionStatus {
	installed: boolean;
	/** Starts at boot. */
	enabled: boolean;
	running: boolean;
	pid: number | null;
	/** The committed `enabled` option: without it the init script starts nothing. */
	active: boolean;
	/** The settings changed after the daemon read them. */
	restart_needed: boolean;
	web_installed: boolean;
	rpc_port: number;
	job: TransmissionJob;
}

export const getStatus = (host: HostContext) =>
	host.call<TransmissionStatus>('nuci.transmission', 'status', {});
export const runService = (host: HostContext, action: ServiceAction) =>
	host.call<TransmissionJob>('nuci.transmission', 'service', { action });
