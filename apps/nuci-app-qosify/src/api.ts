// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type Action = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface ShapedEndpoint {
	active?: boolean;
	ifname?: string;
	ingress?: boolean;
	egress?: boolean;
}

export interface MapEntry {
	type: string;
	addr: string;
	dscp: string;
	file: boolean;
	user: boolean;
}

export interface Status {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	qosify_status: {
		interfaces?: Record<string, ShapedEndpoint>;
		devices?: Record<string, ShapedEndpoint>;
	} | null;
	stats: Record<string, { packets?: number; bytes?: number }> | null;
	entries: MapEntry[];
	networks: string[];
	job: Job;
}

export interface RulesResult {
	path: string;
	content: string;
	size: number;
	truncated: boolean;
}

export const qosifyApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.qosify', 'status'),
	rules: () => host.call<RulesResult>('nuci.qosify', 'rules'),
	writeRules: (content: string) =>
		host.call<{ ok: boolean; size: number }>('nuci.qosify', 'write_rules', { content }),
	service: (action: Action) => host.call<Job>('nuci.qosify', 'service', { action }),
});
