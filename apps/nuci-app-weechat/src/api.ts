// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';

export interface WeechatJob {
	name?: string;
	running?: boolean;
	rc?: number | null;
}

export interface WeechatCert {
	path: string;
	/** Under /etc/weechat/tls, where NuCI can create it. */
	managed: boolean;
	exists: boolean;
	has_cert: boolean;
	has_key: boolean;
	has_generator: boolean;
}

export interface WeechatStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	version: string;
	has_generator: boolean;
	cert: WeechatCert;
	instances: { name: string; running: boolean; pid: number | null }[];
	job: WeechatJob;
}

export const weechatApi = (host: HostContext) => ({
	status: () => host.call<WeechatStatus>('nuci.weechat', 'status'),
	cert: (path: string) => host.call<WeechatCert>('nuci.weechat', 'cert_status', { path }),
	generate: (cn: string, san: string, path: string) =>
		host.call<{ ok: boolean; path: string; cert: WeechatCert }>(
			'nuci.weechat',
			'generate_cert',
			{
				cn,
				san,
				path,
			},
		),
	service: (action: ServiceAction) =>
		host.call<WeechatJob>('nuci.weechat', 'service', { action }),
});
