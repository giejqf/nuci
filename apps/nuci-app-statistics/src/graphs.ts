// SPDX-License-Identifier: Apache-2.0
//
// From what `nuci.statistics series` returns to what a LineChart draws. Pure
// functions: the page decides what to ask for, these shape the answers.

import type { SeriesData, SeriesRow } from './api';

export type Unit = 'bytes' | 'rate' | 'percent' | 'number' | 'ms' | 'celsius' | 'pps';

export interface ChartSeries {
	id: string;
	label: string;
	slot: 1 | 2 | 3 | 4;
	values: (number | null)[];
}
export interface ChartModel {
	id: string;
	title: string;
	/** Milliseconds since the epoch. */
	times: number[];
	series: ChartSeries[];
	unit: Unit;
	/** The window shown, in milliseconds. */
	windowMs: number;
	area?: boolean;
	yMaxAtLeast?: number;
}

/** Translates a key of this app's catalog. */
export type Tr = (key: string) => string;

const SLOTS = [1, 2, 3, 4] as const;

const base = (id: string, title: string, d: SeriesData, unit: Unit): ChartModel => ({
	id,
	title,
	times: d.times.map((s) => s * 1000),
	series: [],
	unit,
	windowMs: d.since * 1000,
});

const byInstance = (d: SeriesData, ti: string): SeriesRow | undefined =>
	d.series.find((r) => r.type_instance === ti);
const byDs = (d: SeriesData, ds: string): SeriesRow | undefined =>
	d.series.find((r) => r.ds === ds);

/** CPU time per state is in jiffies per second; shares of the total are what is shown. */
export function cpuChart(d: SeriesData, tr: Tr): ChartModel {
	const title =
		d.instance === '' ? tr('statistics.cpu') : `${tr('statistics.cpu')} ${d.instance}`;
	const m = base(`cpu-${d.instance}`, title, d, 'percent');
	m.yMaxAtLeast = 100;
	const idle = byInstance(d, 'idle');
	const user = byInstance(d, 'user');
	if (!idle || !user) {
		// ReportByState off or percent values: whatever there is, as it is
		m.series = d.series.slice(0, 4).map((r, i) => ({
			id: r.file,
			label: r.type_instance || r.file,
			slot: SLOTS[i]!,
			values: r.values,
		}));
		return m;
	}
	const state = (name: string, i: number) => byInstance(d, name)?.values[i] ?? 0;
	const share = (names: string[]) =>
		d.times.map((_, i) => {
			if (idle.values[i] == null) return null;
			const total = d.series.reduce((a, r) => a + (r.values[i] ?? 0), 0);
			if (total <= 0) return null;
			return (names.reduce((a, n) => a + state(n, i), 0) / total) * 100;
		});
	m.series = [
		{ id: 'user', label: tr('statistics.cpu.user'), slot: 1, values: share(['user']) },
		{ id: 'system', label: tr('statistics.cpu.system'), slot: 2, values: share(['system']) },
		{ id: 'wait', label: tr('statistics.cpu.wait'), slot: 3, values: share(['wait']) },
		{
			id: 'other',
			label: tr('statistics.cpu.other'),
			slot: 4,
			values: share(['nice', 'interrupt', 'softirq', 'steal']),
		},
	];
	return m;
}

export function memoryChart(d: SeriesData, tr: Tr): ChartModel {
	const m = base('memory', tr('statistics.memory'), d, 'bytes');
	const parts: [string, string][] = [
		['used', 'statistics.memory.used'],
		['buffered', 'statistics.memory.buffered'],
		['cached', 'statistics.memory.cached'],
		['free', 'statistics.memory.free'],
	];
	for (const [ti, key] of parts) {
		const r = byInstance(d, ti);
		if (r)
			m.series.push({
				id: ti,
				label: tr(key),
				slot: SLOTS[m.series.length]!,
				values: r.values,
			});
	}
	return m;
}

export function loadChart(d: SeriesData, tr: Tr): ChartModel {
	const m = base('load', tr('statistics.load'), d, 'number');
	const parts: [string, string][] = [
		['shortterm', 'statistics.load.1'],
		['midterm', 'statistics.load.5'],
		['longterm', 'statistics.load.15'],
	];
	for (const [ds, key] of parts) {
		const r = byDs(d, ds);
		if (r)
			m.series.push({
				id: ds,
				label: tr(key),
				slot: SLOTS[m.series.length]!,
				values: r.values,
			});
	}
	return m;
}

/** if_octets / if_packets: one row per direction (rx, tx). */
export function trafficChart(d: SeriesData, tr: Tr, packets: boolean): ChartModel {
	const m = base(
		`${packets ? 'packets' : 'traffic'}-${d.instance}`,
		`${tr(packets ? 'statistics.packets' : 'statistics.traffic')} ${d.instance}`,
		d,
		packets ? 'pps' : 'rate',
	);
	for (const [ds, key] of [
		['rx', 'statistics.rx'],
		['tx', 'statistics.tx'],
	] as const) {
		const r = byDs(d, ds);
		if (r)
			m.series.push({
				id: ds,
				label: tr(key),
				slot: SLOTS[m.series.length]!,
				values: r.values,
			});
	}
	m.area = true;
	return m;
}

/** One line per pinged host (the type instance), at most four. */
export function pingChart(d: SeriesData, tr: Tr, loss: boolean): ChartModel {
	const m = base(
		loss ? 'ping-loss' : 'ping',
		tr(loss ? 'statistics.ping.loss' : 'statistics.ping'),
		d,
		loss ? 'percent' : 'ms',
	);
	for (const r of d.series.slice(0, 4))
		m.series.push({
			id: r.file,
			label: r.type_instance || r.file,
			slot: SLOTS[m.series.length]!,
			values: loss ? r.values.map((v) => (v == null ? null : v * 100)) : r.values,
		});
	return m;
}

export function dfChart(d: SeriesData, tr: Tr): ChartModel {
	const m = base(
		`df-${d.instance}`,
		`${tr('statistics.disk')} ${mountName(d.instance)}`,
		d,
		'bytes',
	);
	const parts: [string, string][] = [
		['used', 'statistics.disk.used'],
		['free', 'statistics.disk.free'],
		['reserved', 'statistics.disk.reserved'],
	];
	for (const [ti, key] of parts) {
		const r = byInstance(d, ti);
		if (r)
			m.series.push({
				id: ti,
				label: tr(key),
				slot: SLOTS[m.series.length]!,
				values: r.values,
			});
	}
	return m;
}

export function thermalChart(d: SeriesData, tr: Tr): ChartModel {
	const m = base(
		`thermal-${d.instance}`,
		`${tr('statistics.thermal')} ${d.instance}`,
		d,
		'celsius',
	);
	for (const r of d.series.slice(0, 4))
		m.series.push({
			id: r.file,
			label: r.type_instance || d.instance || r.file,
			slot: SLOTS[m.series.length]!,
			values: r.values,
		});
	return m;
}

/** collectd names a mount point by its path with "/" turned into "-"; "root" is "/". */
export function mountName(instance: string): string {
	return instance === 'root' ? '/' : `/${instance.replace(/-/g, '/')}`;
}

/**
 * Values as they are drawn. The axis picks round numbers in the unit it is
 * given, so bytes are drawn in KiB, MiB or GiB, and rates in bits.
 */
export function plotted(m: ChartModel): { series: ChartSeries[]; divisor: number; prefix: string } {
	let divisor = 1;
	let prefix = '';
	if (m.unit === 'rate') divisor = 1 / 8;
	if (m.unit === 'bytes') {
		const max = Math.max(0, ...m.series.flatMap((s) => s.values.map((v) => v ?? 0)));
		const power = Math.min(4, Math.max(0, Math.floor(Math.log2(Math.max(1, max)) / 10)));
		divisor = 1024 ** power;
		prefix = ['', 'K', 'M', 'G', 'T'][power]!;
	}
	if (divisor === 1) return { series: m.series, divisor, prefix };
	return {
		series: m.series.map((s) => ({
			...s,
			values: s.values.map((v) => (v === null ? null : v / divisor)),
		})),
		divisor,
		prefix,
	};
}

/** The ranges offered, in seconds. */
export const RANGES = [600, 3600, 21600, 86400, 604800, 2678400] as const;
/** Refresh period per range (ms): a new point arrives about every range/240 s. */
export const REFRESH: Record<number, number> = {
	600: 10_000,
	3600: 15_000,
	21600: 30_000,
	86400: 60_000,
	604800: 300_000,
	2678400: 300_000,
};

export type GroupId = 'cpu' | 'memory' | 'load' | 'network' | 'ping' | 'disk' | 'thermal';

/** The collectd plugin behind each group of graphs. */
export const GROUP_PLUGIN: Record<GroupId, string> = {
	cpu: 'cpu',
	memory: 'memory',
	load: 'load',
	network: 'interface',
	ping: 'ping',
	disk: 'df',
	thermal: 'thermal',
};
export const GROUPS = Object.keys(GROUP_PLUGIN) as GroupId[];
