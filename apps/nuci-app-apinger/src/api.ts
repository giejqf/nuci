// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}
export interface TargetStatus {
	instance: string;
	target: string;
	address: string;
	source: string;
	sent: number;
	received: number;
	timestamp: number;
	latency: number | null;
	loss: number | null;
	alarms: string[];
}
export interface Status {
	instances: { name: string; running: boolean; report_exists: boolean; truncated: boolean }[];
	targets: TargetStatus[];
	truncated: boolean;
	interfaces: string[];
	/** Targets the start script gives a source address apinger refuses. */
	unusable: { target: string; interface: string; address: string }[];
	enabled: boolean;
	rrdtool: boolean;
	config_valid: boolean;
	job: Job;
}
export interface History {
	/** `loss` in percent, `delay` in milliseconds. */
	rows: { time: number; loss: number | null; delay: number | null }[];
	truncated: boolean;
	updated: number | null;
}
export const apingerApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.apinger', 'status'),
	service: (action: Action) => host.call<Job>('nuci.apinger', 'service', { action }),
	history: (target: string, span: number) =>
		host.call<History>('nuci.apinger', 'history', { target, span }),
});
