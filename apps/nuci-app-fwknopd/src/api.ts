// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export interface Job {
	running: boolean;
	rc?: number | null;
}
export interface Status {
	running: boolean;
	boot: boolean;
	uci_enabled: boolean;
	issues: { section: string; field: string; code: string }[];
	stanzas: { id: string; command_execution: boolean }[];
	job: Job;
}
export interface Keys {
	KEY_BASE64: string;
	HMAC_KEY_BASE64: string;
}
export interface Stanza {
	SOURCE: string;
	[field: string]: string;
}
export interface Custom {
	stanzas: Stanza[];
	warnings: number;
	truncated: boolean;
}
export const fwknopdApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.fwknopd', 'status'),
	service: (action: Action) => host.call<Job>('nuci.fwknopd', 'service', { action }),
	genkey: () => host.call<Keys>('nuci.fwknopd', 'genkey'),
	custom: () => host.call<Custom>('nuci.fwknopd', 'custom'),
	qr: (key_kind: string, key: string, hmac_kind: string, hmac: string) =>
		host.call<{ svg: string }>('nuci.fwknopd', 'qr', { key_kind, key, hmac_kind, hmac }),
});
