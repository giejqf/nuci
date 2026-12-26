// SPDX-License-Identifier: Apache-2.0
// Engine API answers as tables, figures or text.
import type { Json } from './api';

type Obj = { [key: string]: Json };
export type Cell = string | number;
export interface TableResult {
	kind: 'table';
	/** Column titles: `dockerman.col.<key>`, or the text itself when `literal`. */
	columns: { key: string; literal?: boolean; format?: 'bytes' | 'time'; mono?: boolean }[];
	rows: Record<string, Cell>[];
}
export type Result =
	| TableResult
	| { kind: 'text'; text: string }
	| { kind: 'figures'; rows: { key: string; value: number; of?: number; format: Format }[] };
export type Format = 'bytes' | 'number' | 'seconds';

const obj = (v: Json | undefined): Obj =>
	v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const list = (v: Json | undefined): Json[] => (Array.isArray(v) ? v : []);
const num = (v: Json | undefined) => (typeof v === 'number' ? v : 0);

/** Text of a log, a command or a build. */
export function outputText(data: Json | undefined): string | null {
	const o = obj(data);
	if (typeof o.output_b64 === 'string')
		return new TextDecoder().decode(
			Uint8Array.from(atob(o.output_b64), (c) => c.charCodeAt(0)),
		);
	return typeof o.output === 'string' && o.output ? o.output : null;
}

function stats(o: Obj): Result {
	const memory = obj(o.memory_stats);
	// Like `docker stats`: file cache the kernel can drop is not counted.
	const cache = num(obj(memory.stats).inactive_file);
	const sum = (rows: Json[], key: string) =>
		rows.reduce<number>((n, r) => n + num(obj(r)[key]), 0);
	const networks = Object.values(obj(o.networks));
	const blocks = (op: string) =>
		sum(
			list(obj(o.blkio_stats).io_service_bytes_recursive).filter(
				(r) => String(obj(r).op).toLowerCase() === op,
			),
			'value',
		);
	return {
		kind: 'figures',
		rows: [
			{
				key: 'memory',
				value: Math.max(0, num(memory.usage) - cache),
				of: num(memory.limit),
				format: 'bytes',
			},
			{
				key: 'cpu_time',
				value: num(obj(obj(o.cpu_stats).cpu_usage).total_usage) / 1e9,
				format: 'seconds',
			},
			{ key: 'processes', value: num(obj(o.pids_stats).current), format: 'number' },
			{ key: 'received', value: sum(networks, 'rx_bytes'), format: 'bytes' },
			{ key: 'sent', value: sum(networks, 'tx_bytes'), format: 'bytes' },
			{ key: 'read', value: blocks('read'), format: 'bytes' },
			{ key: 'written', value: blocks('write'), format: 'bytes' },
		],
	};
}

/** Disk usage; API 1.52 and later sum it up per kind, before that the client does. */
function usage(o: Obj): TableResult {
	const kinds = [
		['images', 'Images', 'ImageUsage', 'Size', o.LayersSize],
		['containers', 'Containers', 'ContainerUsage', 'SizeRw', undefined],
		['volumes', 'Volumes', 'VolumeUsage', 'Size', undefined],
		['build', 'BuildCache', 'BuildCacheUsage', 'Size', undefined],
	] as const;
	return {
		kind: 'table',
		columns: [{ key: 'kind' }, { key: 'count' }, { key: 'size', format: 'bytes' }],
		rows: kinds.map(([kind, old, now, size, total]) => {
			const rows = list(o[old]).length ? list(o[old]) : list(obj(o[now]).Items);
			const bytes = rows.reduce<number>((n, r) => {
				const row = kind === 'volumes' ? obj(obj(r).UsageData) : obj(r);
				return n + Math.max(0, num(row[size]));
			}, 0);
			return {
				kind,
				count: rows.length,
				size: num(total) || num(obj(o[now]).TotalSize) || bytes,
			};
		}),
	};
}

/** What to show for a finished operation; null when a message is enough. */
export function present(operation: string, data: Json | undefined): Result | null {
	const o = obj(data);
	switch (operation) {
		case 'container.stats':
			return stats(o);
		case 'system.df':
			return usage(o);
		case 'container.top': {
			const titles = list(o.Titles).map(String);
			return {
				kind: 'table',
				columns: titles.map((key) => ({ key, literal: true, mono: true })),
				rows: list(o.Processes).map((p) =>
					Object.fromEntries(list(p).map((v, i) => [titles[i] ?? String(i), String(v)])),
				),
			};
		}
		case 'container.changes':
			return {
				kind: 'table',
				columns: [{ key: 'path', mono: true }, { key: 'change' }],
				rows: list(data).map((r) => ({
					path: String(obj(r).Path),
					change: ['changed', 'added', 'deleted'][num(obj(r).Kind)] ?? '',
				})),
			};
		case 'image.history':
			return {
				kind: 'table',
				columns: [
					{ key: 'created', format: 'time' },
					{ key: 'step', mono: true },
					{ key: 'size', format: 'bytes' },
				],
				rows: list(data).map((r) => ({
					created: num(obj(r).Created),
					step: String(obj(r).CreatedBy || obj(r).Comment || ''),
					size: num(obj(r).Size),
				})),
			};
		case 'container.inspect':
		case 'image.inspect':
		case 'network.inspect':
		case 'volume.inspect':
			return { kind: 'text', text: JSON.stringify(data ?? {}, null, 2) };
		case 'container.logs':
		case 'container.exec':
			return { kind: 'text', text: outputText(data) ?? '' };
		case 'image.build':
			return { kind: 'text', text: outputText(data) ?? '' };
	}
	return null;
}
