// SPDX-License-Identifier: Apache-2.0
import type { Entry, Metric } from './api';
export interface Field {
	section: 'main' | 'schedule' | 'history';
	key: string;
	kind: 'text' | 'toggle' | 'select';
	fallback: string;
	options?: readonly string[];
}
export const fields: Field[] = [
	{ section: 'main', key: 'interface', kind: 'text', fallback: 'wan' },
	{ section: 'main', key: 'server', kind: 'text', fallback: 'auto' },
	{ section: 'main', key: 'server_list', kind: 'text', fallback: '' },
	{
		section: 'main',
		key: 'scheme',
		kind: 'select',
		fallback: 'auto',
		options: ['auto', 'http', 'https'],
	},
	{ section: 'schedule', key: 'enabled', kind: 'toggle', fallback: '0' },
	{
		section: 'schedule',
		key: 'interval',
		kind: 'select',
		fallback: '1d',
		options: ['15m', '30m', '1h', '6h', '12h', '1d'],
	},
	{ section: 'schedule', key: 'days', kind: 'text', fallback: '*' },
	{ section: 'schedule', key: 'hours', kind: 'text', fallback: '2-5' },
	{ section: 'history', key: 'enabled', kind: 'toggle', fallback: '1' },
	{ section: 'history', key: 'path', kind: 'text', fallback: '/tmp/librespeed/history.jsonl' },
	{
		section: 'history',
		key: 'retention',
		kind: 'select',
		fallback: '30d',
		options: ['7d', '30d', '90d', '365d'],
	},
	{ section: 'history', key: 'archive_path', kind: 'text', fallback: '' },
	{
		section: 'history',
		key: 'archive_retention',
		kind: 'select',
		fallback: '365d',
		options: ['90d', '365d', '730d'],
	},
];
export const fieldId = (f: Field) => f.section + '_' + f.key;
export function validUrl(v: string): boolean {
	try {
		const u = new URL(v);
		return (
			['http:', 'https:'].includes(u.protocol) &&
			!!u.hostname &&
			!u.username &&
			!u.password &&
			!Array.from(v).some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127)
		);
	} catch {
		return false;
	}
}
export function safeShare(v: string | undefined): string | undefined {
	return v && validUrl(v) ? v : undefined;
}
export function validPath(v: string): boolean {
	return (
		v.startsWith('/') &&
		v.length <= 256 &&
		!Array.from(v).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
		!v.split('/').some((p) => p === '.' || p === '..') &&
		v.length > 1
	);
}
export function validate(v: Record<string, string>): string | null {
	if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/.test(v.main_interface ?? '')) return 'main_interface';
	if (!/^(auto|[0-9]{1,10})$/.test(v.main_server || 'auto')) return 'main_server';
	if (v.main_server_list && (!validUrl(v.main_server_list) || v.main_server_list.length > 2048))
		return 'main_server_list';
	if (!['auto', 'http', 'https'].includes(v.main_scheme ?? '')) return 'main_scheme';
	const interval = /^([1-9][0-9]?)([mh])$/.exec(v.schedule_interval ?? '');
	if (
		v.schedule_interval !== '1d' &&
		!(interval && Number(interval[1]) <= (interval[2] === 'm' ? 59 : 24))
	)
		return 'schedule_interval';
	const days = v.schedule_days || '*';
	if (days !== '*' && !/^[0-6](?:-[0-6])?(?:,[0-6](?:-[0-6])?)*$/.test(days))
		return 'schedule_days';
	if (
		days !== '*' &&
		days
			.split(',')
			.some((p) => p.includes('-') && Number(p.split('-')[0]) > Number(p.split('-')[1]))
	)
		return 'schedule_days';
	if (v.schedule_hours) {
		const h = /^([01]?[0-9]|2[0-3])(?:-([01]?[0-9]|2[0-3]))?$/.exec(v.schedule_hours);
		if (!h || (h[2] !== undefined && Number(h[1]) > Number(h[2]))) return 'schedule_hours';
	}
	if (!validPath(v.history_path || '/tmp/librespeed/history.jsonl')) return 'history_path';
	if (v.history_archive_path && !validPath(v.history_archive_path)) return 'history_archive_path';
	for (const f of fields.filter((f) => f.kind === 'toggle'))
		if (!['0', '1'].includes(v[fieldId(f)] ?? '')) return fieldId(f);
	for (const f of fields.filter((f) => f.key === 'retention' || f.key === 'archive_retention'))
		if (!f.options?.includes(v[fieldId(f)] ?? '')) return fieldId(f);
	return null;
}
export function statistics(
	rows: Entry[],
	metric: Metric,
): { min: number; avg: number; max: number; latest: number } | null {
	const valid = rows.filter(
		(r) => typeof r[metric] === 'number' && Number.isFinite(r[metric]) && r[metric]! >= 0,
	);
	if (!valid.length) return null;
	return {
		min: Math.min(...valid.map((r) => r[`${metric}_min`] ?? r[metric]!)),
		avg: valid.reduce((a, r) => a + r[metric]!, 0) / valid.length,
		max: Math.max(...valid.map((r) => r[`${metric}_max`] ?? r[metric]!)),
		latest: valid.at(-1)![metric]!,
	};
}
export function comparison(
	current: Entry[],
	previous: Entry[],
	metric: Metric,
	resolution: string,
	priorResolution: string,
): number | null {
	if (resolution !== priorResolution) return null;
	const a = statistics(current, metric),
		b = statistics(previous, metric);
	return a && b && b.avg > 0 ? ((a.avg - b.avg) / b.avg) * 100 : null;
}
export const entryTime = (entry: Entry): number => entry.epoch ?? entry.finished ?? 0;
export function filterHistory(rows: Entry[], server: string, iface: string): Entry[] {
	return rows
		.filter((r) => (!server || r.server?.name === server) && (!iface || r.interface === iface))
		.sort((a, b) => entryTime(a) - entryTime(b));
}
