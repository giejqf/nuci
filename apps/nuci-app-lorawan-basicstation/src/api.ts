// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Status {
	running: boolean;
	pid: number | null;
	present: boolean;
	native_running: boolean;
	managed: boolean;
	boot: boolean;
	issues: { id: string; field: string; code: string }[];
	station_id: string;
	devices: { name: string; mac: string; physical: boolean }[];
	radio_present: boolean;
	credentials: {
		id: string;
		cred: string;
		mode: string;
		key_configured: boolean;
		token_configured: boolean;
	}[];
	job: { running: boolean; rc?: number | null };
}
export interface Certificate {
	path: string;
	text: string;
	revision: string;
}
export interface Log {
	text: string;
	redacted: number;
	truncated: boolean;
}
export const basicstationApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.basicstation', 'status'),
	log: () => host.call<Log>('nuci.basicstation', 'log'),
	service: (action: Action) => host.call('nuci.basicstation', 'service', { action }),
	certificateGet: (kind: 'trust' | 'crt') =>
		host.call<Certificate>('nuci.basicstation', 'certificate_get', { kind }),
	certificateSet: (kind: 'trust' | 'crt', text: string, revision: string) =>
		host.call<Certificate>('nuci.basicstation', 'certificate_set', { kind, text, revision }),
});
