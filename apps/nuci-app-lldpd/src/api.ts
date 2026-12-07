// SPDX-License-Identifier: Apache-2.0
import type { HostContext } from '@nuci/app-sdk';
export type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export interface Native {
	[key: string]: Json;
}
export interface Status {
	running: boolean;
	pid: number | null;
	boot: boolean;
	neighbors: Native[];
	interfaces: Native[];
	statistics: Native[];
	chassis: Native;
	features: string;
	snmp: boolean;
	issues: { field: string; code: string; id?: string }[];
	truncated: boolean;
	job: { running: boolean; rc?: number | null };
}
export const lldpdApi = (host: HostContext) => ({
	status: () => host.call<Status>('nuci.lldpd', 'status'),
	service: (action: Action) => host.call('nuci.lldpd', 'service', { action }),
});
export const object = (v: Json | undefined): Native =>
	v && typeof v === 'object' && !Array.isArray(v) ? v : {};
export const first = (o: Native, k: string): Native =>
	object(Array.isArray(o[k]) ? o[k][0] : undefined);
export const value = (o: Native, k: string): string => {
	const a = first(o, k);
	return String(a.value ?? a[k] ?? '');
};
export const chassis = (o: Native) => first(o, 'chassis');
export function detailRows(o: Native): [string, string][] {
	const result: [string, string][] = [];
	function walk(v: Json, key: string, depth: number) {
		if (result.length >= 200 || depth > 10) return;
		if (Array.isArray(v)) {
			v.forEach((item, i) =>
				walk(item, key + (v.length > 1 ? ` [${i + 1}]` : ''), depth + 1),
			);
		} else if (v && typeof v === 'object') {
			for (const [k, item] of Object.entries(v))
				walk(item, key ? key + '.' + k : k, depth + 1);
		} else if (v !== null) result.push([key, String(v)]);
	}
	walk(o, '', 0);
	return result;
}
