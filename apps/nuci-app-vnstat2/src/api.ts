// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
import type { ServiceAction } from '@nuci/ui';
import type { Graph, Period } from './vnstat2';

export interface VnstatInstanceStatus {
	name: string;
	running: boolean;
	pid: number | null;
}

export interface VnstatJob {
	name: string;
	running: boolean;
	rc?: number | null;
}

export interface VnstatTrafficEntry {
	date: { year: number; month?: number; day?: number };
	time?: { hour: number; minute: number };
	/** Bytes. */
	rx: number;
	tx: number;
}

export interface VnstatTraffic {
	iface: string;
	period: Period;
	total: { rx: number; tx: number };
	/** Oldest first; the top days start with the busiest. */
	entries: VnstatTrafficEntry[];
}

export interface VnstatStatus {
	installed: boolean;
	has_vnstati: boolean;
	enabled: boolean;
	running: boolean;
	db_interfaces: string[];
	/** The recorded traffic is lost at a reboot: the database is on a RAM disk. */
	volatile: boolean;
	instances: VnstatInstanceStatus[];
	job: VnstatJob;
}

export function getStatus(host: HostContext): Promise<VnstatStatus> {
	return host.call<VnstatStatus>('nuci.vnstat2', 'status');
}

export function getTraffic(
	host: HostContext,
	iface: string,
	period: Period,
): Promise<VnstatTraffic> {
	return host.call<VnstatTraffic>('nuci.vnstat2', 'traffic', { iface, period });
}

export function getGraph(
	host: HostContext,
	iface: string,
	mode: Graph,
	dark: boolean,
): Promise<{ available: boolean; png_base64: string }> {
	return host.call<{ available: boolean; png_base64: string }>('nuci.vnstat2', 'graph', {
		iface,
		mode,
		dark,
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
	action: ServiceAction,
): Promise<{ name: string; running: boolean }> {
	return host.call<{ name: string; running: boolean }>('nuci.vnstat2', 'service', { action });
}
