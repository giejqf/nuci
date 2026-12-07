// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export interface Job {
	name: string;
	running: boolean;
	rc?: number | null;
	log?: string;
}
export interface Slot {
	id: number;
	selected: boolean;
	active: boolean;
	kernel: string | null;
	root: string | null;
	label: string | null;
	firmware: string | null;
}
export interface Status {
	board: string;
	name: string;
	supported: boolean;
	reason: 'unknown_board' | 'layout' | 'selector' | null;
	active: number | null;
	selected: number | null;
	slots: Slot[];
	one_way: number | null;
	inspection: Job;
	details: {
		board: string;
		bank: number;
		description: string | null;
		version: string | null;
		error: 'tools' | 'format' | 'read' | null;
	}[];
	poweroff: boolean;
	reboot: boolean;
	job: Job;
}
export const advancedRebootApi = (host: HostContext) => ({
	inspect: (bank: number) => host.call<Job>('nuci.advanced-reboot', 'inspect', { bank }),
	status: () => host.call<Status>('nuci.advanced-reboot', 'status'),
	select: (bank: number, expected: number, acknowledge: boolean) =>
		host.call<Job>('nuci.advanced-reboot', 'select', {
			bank,
			expected,
			confirm: true,
			acknowledge,
		}),
	reboot: () => host.call<Job>('nuci.advanced-reboot', 'reboot', { confirm: true }),
	poweroff: () => host.call<Job>('nuci.advanced-reboot', 'poweroff', { confirm: true }),
});
