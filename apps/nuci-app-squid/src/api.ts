// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export type SquidFileTarget = 'config_file' | 'mime_table';

export interface SquidJob {
	name: string;
	running: boolean;
	rc: number | null;
}

export interface SquidStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	version: string | null;
	has_icmp: boolean;
	has_ssl_crtd: boolean;
	/** The committed paths; get_file and write_file use them. */
	config_file: string;
	mime_table: string;
	job: SquidJob;
}

export interface SquidFileContent {
	target: SquidFileTarget;
	path: string;
	content: string;
	size: number;
	truncated: boolean;
}

export interface SquidWriteResult {
	ok: boolean;
	target: SquidFileTarget;
	path: string;
	bytes: number;
}

export const squidApi = (host: HostContext) => ({
	status: () => host.call<SquidStatus>('nuci.squid', 'status', {}),
	getFile: (target: SquidFileTarget) =>
		host.call<SquidFileContent>('nuci.squid', 'get_file', { target }),
	writeFile: (target: SquidFileTarget, content: string) =>
		host.call<SquidWriteResult>('nuci.squid', 'write_file', { target, content }),
	service: (action: ServiceAction) => host.call('nuci.squid', 'service', { action }),
});
