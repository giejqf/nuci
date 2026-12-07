// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type RustdeskAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface DaemonInfo {
	exists: boolean;
	running: boolean;
	pid: number | null;
	version: string | null;
}

export interface RustdeskJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface RustdeskStatus {
	installed: boolean;
	enabled: boolean;
	hbbs: DaemonInfo;
	hbbr: DaemonInfo;
	key: {
		exists: boolean;
		public_key: string | null;
		path: string;
	};
	job: RustdeskJob;
}

export interface RustdeskLog {
	text: string;
	truncated: boolean;
}

export const rustdeskApi = (host: HostContext) => ({
	status: () => host.call<RustdeskStatus>('nuci.rustdesk-server', 'status'),
	log: () => host.call<RustdeskLog>('nuci.rustdesk-server', 'log'),
	service: (action: RustdeskAction) =>
		host.call<RustdeskJob>('nuci.rustdesk-server', 'service', { action }),
	regenerateKey: () =>
		host.call<{ ok: boolean; deleted: boolean; job: RustdeskJob }>(
			'nuci.rustdesk-server',
			'regenerate_key',
		),
});
