// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type SmartdnsAction =
	'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable' | 'updatefiles';

export type SmartdnsFileName = 'custom' | 'address' | 'blacklist' | 'forwarding' | 'block';

export interface SmartdnsJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface SmartdnsStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	pid: number | null;
	dnsmasq_forwarded: boolean | null;
	job: SmartdnsJob;
}

export interface SmartdnsFile {
	name: SmartdnsFileName;
	path: string;
	content: string;
	size: number;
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
