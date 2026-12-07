// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export interface Job {
	id: string;
	running: boolean;
	started?: number | null;
	finished?: number | null;
	rc?: number | null;
	output: string;
	truncated: boolean;
}
export const commandsApi = (host: HostContext) => ({
	status: (id: string) => host.call<Job>('nuci.commands', 'status', { id }),
	run: (id: string, args: string[]) => host.call<Job>('nuci.commands', 'run', { id, args }),
});
