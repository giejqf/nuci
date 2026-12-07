// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'stop-sysntpd';
export interface Job {
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Tracking {
	reference: string;
	address: string;
	stratum: number;
	reference_time: number;
	system_offset: number;
	last_offset: number;
	rms_offset: number;
	frequency: number;
	residual_frequency: number;
	skew: number;
	root_delay: number;
	root_dispersion: number;
	interval: number;
	leap: string;
}
export interface Source {
	mode: string;
	state: string;
	address: string;
	stratum: number;
	poll: number;
	reach: string;
	last_rx: number;
	offset: number;
	measured_offset: number;
	error: number;
}
export interface SourceStats {
	address: string;
	samples: number;
	runs: number;
	span: number;
	frequency: number;
	skew: number;
	offset: number;
	stddev: number;
}
export interface Status {
	running: boolean;
	boot: boolean;
	sysntpd_running: boolean;
	nts: boolean;
	version: string;
	config_valid: boolean;
	tracking: Tracking | null;
	sources: Source[];
	stats: SourceStats[];
	activity: number[];
	truncated: boolean;
	job: Job;
}
export interface Report {
	text: string;
	truncated: boolean;
}
export const chronyApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.chrony', 'status'),
	service: (action: Action) => host.call<Job>('nuci.chrony', 'service', { action }),
	report: (kind: 'config' | 'log') => host.call<Report>('nuci.chrony', 'report', { kind }),
});
