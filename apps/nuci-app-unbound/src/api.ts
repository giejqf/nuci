// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface UnboundInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface UnboundJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface UnboundStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	has_control: boolean;
	instances: UnboundInstanceStatus[];
	job: UnboundJob;
}

export interface UnboundStats {
	has_control: boolean;
	running: boolean;
	stats: string;
	local_zones: string;
	local_data: string;
	log: string;
}

export type UnboundFileName = 'srv' | 'ext' | 'manual' | 'generated';
export type UnboundWritableFile = 'srv' | 'ext' | 'manual';

export interface UnboundFileContent {
	name: UnboundFileName;
	path: string;
	writable: boolean;
	exists: boolean;
	truncated?: boolean;
	content: string;
}

export type UnboundAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<UnboundStatus> {
	return host.call<UnboundStatus>('nuci.unbound', 'status');
}

export function runService(
	host: HostContext,
	action: UnboundAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.unbound', 'service', { action });
}

export function getStats(host: HostContext): Promise<UnboundStats> {
	return host.call<UnboundStats>('nuci.unbound', 'stats');
}

export function readConfigFile(
	host: HostContext,
	name: UnboundFileName,
): Promise<UnboundFileContent> {
	return host.call<UnboundFileContent>('nuci.unbound', 'read_file', { name });
}

export function writeConfigFile(
	host: HostContext,
	name: UnboundWritableFile,
	content: string,
): Promise<{ saved: boolean; path: string; bytes: number }> {
	return host.call<{ saved: boolean; path: string; bytes: number }>(
		'nuci.unbound',
		'write_file',
		{
			name,
			content,
		},
	);
}
