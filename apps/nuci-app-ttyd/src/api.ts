// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export type TtydAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export interface TtydInstance {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface TtydJob {
	name: string;
	running: boolean;
	code?: number | null;
}

export interface TtydStatus {
	installed: boolean;
	enabled: boolean;
	running: boolean;
	instances: TtydInstance[];
	job: TtydJob;
}

export const ttydApi = (host: HostContext) => ({
	status: () => host.call<TtydStatus>('nuci.ttyd', 'status', {}),
	service: (action: TtydAction) => host.call<TtydJob>('nuci.ttyd', 'service', { action }),
});
