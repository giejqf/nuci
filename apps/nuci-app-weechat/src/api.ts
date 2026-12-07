// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface WeechatInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface WeechatJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface WeechatCertInfo {
	path: string;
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
	cert: WeechatCertInfo;
	instances: WeechatInstanceStatus[];
	job: WeechatJob;
}

export type WeechatAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<WeechatStatus> {
	return host.call<WeechatStatus>('nuci.weechat', 'status');
}

export function getCertStatus(host: HostContext, path: string): Promise<WeechatCertInfo> {
	return host.call<WeechatCertInfo>('nuci.weechat', 'cert_status', { path });
}

export function generateCert(
	host: HostContext,
	cn: string,
	san: string,
	path: string,
): Promise<{ ok: boolean; path?: string; error?: string; cert?: WeechatCertInfo }> {
	return host.call<{ ok: boolean; path?: string; error?: string; cert?: WeechatCertInfo }>(
		'nuci.weechat',
		'generate_cert',
		{ cn, san, path },
	);
}

export function runService(
	host: HostContext,
	action: WeechatAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.weechat', 'service', { action });
}
