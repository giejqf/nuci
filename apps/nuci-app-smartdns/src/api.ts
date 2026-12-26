// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export type SmartdnsAction = ServiceAction | 'updatefiles';

export const FILES = ['custom', 'address', 'blacklist', 'forwarding', 'block'] as const;
export type SmartdnsFileName = (typeof FILES)[number];

export interface SmartdnsJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface SmartdnsStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	/** null when dnsmasq is not meant to forward to SmartDNS. */
	dnsmasq_forwarded: boolean | null;
	job: SmartdnsJob;
}

export interface SmartdnsFile {
	name: SmartdnsFileName;
	path: string;
	content: string;
	size: number;
	/** Only the first part of the file: it must not be written back. */
	truncated: boolean;
}

export const smartdnsApi = (host: HostContext) => ({
	status: () => host.call<SmartdnsStatus>('nuci.smartdns', 'status'),
	getFile: (name: SmartdnsFileName) =>
		host.call<SmartdnsFile>('nuci.smartdns', 'get_file', { name }),
	writeFile: (name: SmartdnsFileName, content: string) =>
		host.call<{ ok: boolean; name: string; size: number }>('nuci.smartdns', 'write_file', {
			name,
			content,
		}),
	service: (action: SmartdnsAction) =>
		host.call<SmartdnsJob>('nuci.smartdns', 'service', { action }),
});
