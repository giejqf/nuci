// SPDX-License-Identifier: Apache-2.0
// Typed wrappers for nuci.openvpn (AGENTS.md rule 5; fixture: docs/ubus-contracts/nuci.openvpn.json).

import type { HostContext } from '@nuci/app-sdk';

export interface Client {
	name: string;
	address: string;
	virtual_address: string | null;
	rx: number;
	tx: number;
	since: string;
}
export interface Instance {
	name: string;
	/** A section of /etc/config/openvpn (else a file /etc/openvpn/<name>.conf). */
	uci: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	/** "up": initialisation completed; "starting"; "running" (no log to tell); "stopped". */
	state: 'up' | 'starting' | 'running' | 'stopped';
	device: string | null;
	address: string | null;
	/** The last error of the instance's log while it is not up. */
	error: string | null;
	clients: Client[];
	/** uci options naming a file that does not exist. */
	missing: string[];
}
export interface Job {
	name: string;
	running: boolean;
	log?: string;
	rc?: number | null;
	started?: number | null;
}
export interface Status {
	/** The init script is enabled (starts at boot). */
	enabled: boolean;
	running: boolean;
	autostart: boolean;
	instances: Instance[];
	job: Job;
}
export interface LogLine {
	time: string;
	text: string;
}
export interface VpnFile {
	name: string;
	size: number;
	mtime: number;
	kind: 'config' | 'credential';
	/** A configuration with inline keys or passwords (hidden when shown). */
	secrets?: boolean;
}
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';

export const openvpnApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.openvpn', 'status'),
	log: (name: string) => host.call<{ lines: LogLine[] }>('nuci.openvpn', 'log', { name }),
	service: (action: Action, name?: string) =>
		host.call<Job>('nuci.openvpn', 'service', name ? { action, name } : { action }),
	files: () => host.call<{ files: VpnFile[] }>('nuci.openvpn', 'files'),
	readFile: (name: string) =>
		host.call<{ name: string; content: string; secrets: boolean; size: number }>(
			'nuci.openvpn',
			'file_read',
			{ name },
		),
	writeFile: (name: string, content: string) =>
		host.call<VpnFile>('nuci.openvpn', 'file_write', { name, content }),
	deleteFile: (name: string) =>
		host.call<{ name: string }>('nuci.openvpn', 'file_delete', { name }),
	genkey: (name: string, kind: 'tls-crypt' | 'secret') =>
		host.call<VpnFile>('nuci.openvpn', 'genkey', { name, kind }),
});

export const NAME_RE = /^[A-Za-z0-9_]{1,32}$/;
/** File names the router accepts in /etc/openvpn (the server checks again). */
export const FILE_RE =
	/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(ovpn|conf|crt|cer|pem|key|crl|dh|auth|pass)$/;
