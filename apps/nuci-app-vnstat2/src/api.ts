// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';

export interface VnstatInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface VnstatJob {
	name: string;
	running: boolean;
	exit_code: number | null;
	started: number | null;
	finished: number | null;
}

export interface VnstatTrafficEntry {
	id?: number;
	date?: { year?: number; month?: number; day?: number };
	time?: { hour?: number; minute?: number };
	rx: number;
	tx: number;
}

export interface VnstatInterfaceStats {
	name: string;
	alias?: string;
	traffic?: {
		total?: { rx: number; tx: number };
		fiveminute?: VnstatTrafficEntry[];
		hour?: VnstatTrafficEntry[];
		day?: VnstatTrafficEntry[];
		month?: VnstatTrafficEntry[];
		year?: VnstatTrafficEntry[];
		top?: VnstatTrafficEntry[];
	};
}

export interface VnstatStatus {
	installed: boolean;
	has_vnstati: boolean;
	enabled: boolean;
	running: boolean;
	db_interfaces: string[];
	stats: { vnstatversion?: string; interfaces?: VnstatInterfaceStats[] } | null;
	instances: VnstatInstanceStatus[];
	job: VnstatJob;
}

export type VnstatGraphMode = 's' | 't' | '5' | 'h' | 'd' | 'm' | 'y';
export type VnstatAction = 'start' | 'stop' | 'restart' | 'reload' | 'enable' | 'disable';

export function getStatus(host: HostContext): Promise<VnstatStatus> {
	return host.call<VnstatStatus>('nuci.vnstat2', 'status');
}

export function getGraph(
	host: HostContext,
	iface: string,
	mode: VnstatGraphMode,
): Promise<{ available: boolean; png_base64: string }> {
	return host.call<{ available: boolean; png_base64: string }>('nuci.vnstat2', 'graph', {
		iface,
		mode,
	});
}

export function removeInterface(
	host: HostContext,
	iface: string,
): Promise<{ ok: boolean; iface: string }> {
	return host.call<{ ok: boolean; iface: string }>('nuci.vnstat2', 'remove_iface', { iface });
}

export function resetInterface(
	host: HostContext,
	iface: string,
): Promise<{ ok: boolean; iface: string }> {
	return host.call<{ ok: boolean; iface: string }>('nuci.vnstat2', 'reset_iface', { iface });
}

export function runService(
	host: HostContext,
	action: VnstatAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.vnstat2', 'service', { action });
}
