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
const list = (o: Native, k: string) => (Array.isArray(o[k]) ? o[k].map(object) : []);
export const managementAddresses = (o: Native) =>
	list(o, 'mgmt-ip')
		.map((v) => String(v.value ?? ''))
		.filter(Boolean);
/** Enabled capabilities of a chassis. */
export const capabilities = (o: Native) =>
	list(o, 'capability')
		.filter((v) => v.enabled)
		.map((v) => String(v.type ?? ''));
/** lldpd prints ages as "1 day, 02:03:04"; null for anything else. */
export function ageSeconds(s: string): number | null {
	const m = /^(\d+) days?, (\d+):(\d\d):(\d\d)$/.exec(s);
	return m ? +m[1]! * 86_400 + +m[2]! * 3600 + +m[3]! * 60 + +m[4]! : null;
}
const name = (key: string) => key.replace(/-/g, ' ');

/** One line of text for a list of plain records, or null when they are nested. */
function summary(items: Json[]): string | null {
	const texts: string[] = [];
	for (const item of items) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
		const { type, value: text, enabled, available, ...rest } = item;
		if (Object.keys(rest).length) return null;
		if (typeof text === 'string')
			texts.push(typeof type === 'string' ? `${text} (${type})` : text);
		else if (typeof type === 'string') {
			if (enabled !== false && available !== false) texts.push(type);
		} else return null;
	}
	return texts.join(', ');
}

/** What a peer announced, as [attribute path, text]; the names are lldpd's own. */
export function detailRows(o: Native): [string, string][] {
	const result: [string, string][] = [];
	function walk(v: Json, path: string, depth: number) {
		if (result.length >= 200 || depth > 10) return;
		if (Array.isArray(v)) {
			const text = summary(v);
			if (text === null)
				v.forEach((item, i) =>
					walk(item, path + (v.length > 1 ? ` ${i + 1}` : ''), depth + 1),
				);
			else if (text) result.push([path, text]);
		} else if (v && typeof v === 'object') {
			for (const [k, item] of Object.entries(v))
				walk(item, path ? `${path} / ${name(k)}` : name(k), depth + 1);
		} else if (v !== null) result.push([path, String(v)]);
	}
	walk(o, '', 0);
	return result;
}
