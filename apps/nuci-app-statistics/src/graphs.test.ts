// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { SeriesData, SeriesRow } from './api';
import {
	cpuChart,
	dfChart,
	loadChart,
	memoryChart,
	mountName,
	pingChart,
	plotted,
	trafficChart,
} from './graphs';

const tr = (k: string) => k;
const row = (type: string, ti: string, values: (number | null)[], ds = 'value'): SeriesRow => ({
	file: ti ? `${type}-${ti}` : type,
	type,
	type_instance: ti,
	ds,
	values,
});
const data = (plugin: string, instance: string, series: SeriesRow[], n = 3): SeriesData => ({
	host: 'OpenWrt',
	plugin,
	instance,
	since: 600,
	step: 10,
	times: Array.from({ length: n }, (_, i) => 1000 + i * 10),
	series,
});

describe('cpuChart', () => {
	it('turns jiffies per second into shares of the total', () => {
		const d = data('cpu', '0', [
			row('cpu', 'idle', [90, 50, null]),
			row('cpu', 'user', [5, 25, null]),
			row('cpu', 'system', [3, 15, null]),
			row('cpu', 'wait', [1, 5, null]),
			row('cpu', 'softirq', [1, 5, null]),
		]);
		const m = cpuChart(d, tr);
		expect(m.title).toBe('statistics.cpu 0');
		expect(m.times).toEqual([1_000_000, 1_010_000, 1_020_000]);
		expect(m.windowMs).toBe(600_000);
		const [user, system, wait, other] = m.series.map((s) => s.values);
		expect(user).toEqual([5, 25, null]);
		expect(system).toEqual([3, 15, null]);
		expect(wait).toEqual([1, 5, null]);
		expect(other).toEqual([1, 5, null]);
		expect(m.series.map((s) => s.slot)).toEqual([1, 2, 3, 4]);
	});
	it('falls back to the files it has when states are not reported', () => {
		const m = cpuChart(data('cpu', '', [row('percent', 'active', [3, 4, 5])]), tr);
		expect(m.title).toBe('statistics.cpu');
		expect(m.series).toHaveLength(1);
		expect(m.series[0]!.values).toEqual([3, 4, 5]);
	});
});

describe('other charts', () => {
	it('memory keeps used, buffered, cached, free in that order', () => {
		const m = memoryChart(
			data('memory', '', [
				row('memory', 'free', [1, 1, 1]),
				row('memory', 'used', [2, 2, 2]),
				row('memory', 'slab_recl', [9, 9, 9]),
			]),
			tr,
		);
		expect(m.series.map((s) => s.id)).toEqual(['used', 'free']);
		expect(m.series.map((s) => s.slot)).toEqual([1, 2]);
		expect(m.unit).toBe('bytes');
	});
	it('load is one file with three data sources', () => {
		const m = loadChart(
			data('load', '', [
				row('load', '', [1, 1, 1], 'shortterm'),
				row('load', '', [2, 2, 2], 'midterm'),
				row('load', '', [3, 3, 3], 'longterm'),
			]),
			tr,
		);
		expect(m.series.map((s) => s.label)).toEqual([
			'statistics.load.1',
			'statistics.load.5',
			'statistics.load.15',
		]);
	});
	it('traffic: rx then tx, in rate units; packets in pps', () => {
		const d = data('interface', 'br-lan', [
			row('if_octets', '', [1, 2, 3], 'tx'),
			row('if_octets', '', [4, 5, 6], 'rx'),
		]);
		const m = trafficChart(d, tr, false);
		expect(m.series.map((s) => s.id)).toEqual(['rx', 'tx']);
		expect(m.series[0]!.values).toEqual([4, 5, 6]);
		expect(m.unit).toBe('rate');
		expect(trafficChart(d, tr, true).unit).toBe('pps');
	});
	it('ping: a line per host, loss as percent, at most four', () => {
		const rows = ['a', 'b', 'c', 'd', 'e'].map((h) => row('ping', h, [0.5, null, 1]));
		const m = pingChart(data('ping', '', rows), tr, false);
		expect(m.series).toHaveLength(4);
		expect(m.series[0]!.label).toBe('a');
		const loss = pingChart(
			data('ping', '', [row('ping_droprate', 'a', [0, 0.5, null])]),
			tr,
			true,
		);
		expect(loss.series[0]!.values).toEqual([0, 50, null]);
		expect(loss.unit).toBe('percent');
	});
	it('df: used, free, reserved with the mount point in the title', () => {
		const m = dfChart(
			data('df', 'overlay', [
				row('df_complex', 'reserved', [0, 0, 0]),
				row('df_complex', 'used', [5, 5, 5]),
				row('df_complex', 'free', [7, 7, 7]),
			]),
			tr,
		);
		expect(m.title).toBe('statistics.disk /overlay');
		expect(m.series.map((s) => s.id)).toEqual(['used', 'free', 'reserved']);
	});
	it('mount names: collectd turns slashes into dashes', () => {
		expect(mountName('root')).toBe('/');
		expect(mountName('tmp')).toBe('/tmp');
		expect(mountName('sys-firmware-efi-efivars')).toBe('/sys/firmware/efi/efivars');
	});
});

describe('plotted', () => {
	const mem = (values: (number | null)[]) =>
		memoryChart(data('memory', '', [row('memory', 'used', values)]), tr);

	it('draws bytes in the unit of the largest value', () => {
		const p = plotted(mem([512 * 1024 ** 2, null, 100 * 1024 ** 2]));
		expect(p.prefix).toBe('M');
		expect(p.series[0]!.values).toEqual([512, null, 100]);
		expect(100 * p.divisor).toBe(100 * 1024 ** 2);
		expect(plotted(mem([0, null, 1000])).prefix).toBe('');
		expect(plotted(mem([1024 ** 3, 1, 1])).prefix).toBe('G');
	});

	it('draws rates in bits and leaves other units alone', () => {
		const rate = trafficChart(
			data('interface', 'eth0', [row('if_octets', '', [125, null, 0], 'rx')]),
			tr,
			false,
		);
		expect(plotted(rate).series[0]!.values).toEqual([1000, null, 0]);
		const load = loadChart(data('load', '', [row('load', '', [1, 2, 3], 'shortterm')]), tr);
		expect(plotted(load).series).toBe(load.series);
	});
});
