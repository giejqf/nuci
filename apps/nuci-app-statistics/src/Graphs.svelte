<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	The graphs: one kind of data collectd has stored at a time (nuci.statistics
	sources), drawn with @nuci/ui's LineChart from `nuci.statistics series`.
	Only the chosen kind is read, and only while the document is visible.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		compact,
		formatBytes,
		formatNumber,
		formatPercent,
		formatRate,
		LineChart,
		Loading,
		poll,
		Section,
		Select,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { statisticsApi, type SeriesData, type Sources } from './api';
	import {
		cpuChart,
		dfChart,
		GROUP_PLUGIN,
		GROUPS,
		loadChart,
		memoryChart,
		mountName,
		pingChart,
		plotted,
		RANGES,
		REFRESH,
		thermalChart,
		trafficChart,
		type ChartModel,
		type GroupId,
		type Unit,
	} from './graphs';

	let { host, rrdtool }: { host: HostContext; rrdtool: boolean } = $props();
	const api = $derived(statisticsApi(host));

	let src = $state<Sources | null>(null);
	let range = $state(3600);
	let group = $state<string>('cpu');
	let iface = $state('');
	let mount = $state('');
	/** null while the first answer for the current choice is on its way. */
	let charts = $state<ChartModel[] | null>(null);
	let failed = $state(false);
	let error = $state('');

	const instances = (plugin: string): string[] =>
		(src?.sources ?? []).filter((s) => s.plugin === plugin).map((s) => s.instance);
	const groups = $derived(GROUPS.filter((g) => instances(GROUP_PLUGIN[g]).length > 0));
	// A primitive key: the poll below restarts only when the data sets change.
	const key = $derived((src?.sources ?? []).map((s) => `${s.plugin}:${s.instance}`).join(' '));
	const ifaces = $derived(instances('interface'));
	const mounts = $derived(instances('df'));
	// The chosen kind can lose its data.
	const active = $derived(groups.find((g) => g === group) ?? groups[0] ?? 'cpu');

	$effect(() => {
		// default choices once the instances are known
		if (!ifaces.includes(iface))
			iface =
				ifaces.find((i) => i === 'br-lan') ??
				ifaces.find((i) => i !== 'lo') ??
				ifaces[0] ??
				'';
		if (!mounts.includes(mount)) mount = mounts.find((m) => m === 'overlay') ?? mounts[0] ?? '';
	});

	const tr = (k: string) => t(k);
	const FORMAT: Record<Unit, (v: number) => string> = {
		bytes: (v) => formatBytes(v),
		rate: (v) => formatRate(v),
		percent: (v) => formatPercent(v / 100, 1),
		number: (v) => formatNumber(v, 2),
		ms: (v) => `${formatNumber(v, 2)} ms`,
		celsius: (v) => `${formatNumber(v, 1)} °C`,
		pps: (v) => t('statistics.packet_rate', { rate: formatNumber(v, 1) }),
	};
	const TICK_UNIT: Partial<Record<Unit, string>> = {
		// "%" or " %", as the language writes it.
		percent: formatPercent(0).replace('0', ''),
		ms: ' ms',
		celsius: ' °C',
	};
	/** Axis labels; values arrive scaled by plotted(). */
	const tick = (c: ChartModel, prefix: string) => (v: number) => {
		const unit = TICK_UNIT[c.unit];
		if (unit) return `${formatNumber(v, 1)}${unit}`;
		if (c.unit === 'number') return formatNumber(v, 2);
		return prefix && v !== 0 ? `${formatNumber(v, 1)}${prefix}` : compact(v);
	};

	async function refreshSources() {
		try {
			src = await api.sources();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	async function build(
		g: GroupId,
		since: number,
		insts: { iface: string; mount: string; all: string[] },
	): Promise<{ charts: ChartModel[]; failed: boolean }> {
		const get = (plugin: string, instance: string, type?: string): Promise<SeriesData> =>
			api.series({ plugin, instance, type, since, points: 240 });
		// Each request with the chart its answer becomes; unreadable data sets are left out.
		const draw = async (jobs: [Promise<SeriesData>, (d: SeriesData) => ChartModel][]) => {
			const results = await Promise.allSettled(jobs.map(([request]) => request));
			const drawn = results.flatMap((r, i) =>
				r.status === 'fulfilled' ? [jobs[i]![1](r.value)] : [],
			);
			return { charts: drawn, failed: drawn.length === 0 && jobs.length > 0 };
		};
		switch (g) {
			case 'cpu':
				return draw(
					insts.all.slice(0, 8).map((i) => [get('cpu', i), (d) => cpuChart(d, tr)]),
				);
			case 'memory':
				return draw([[get('memory', '', 'memory'), (d) => memoryChart(d, tr)]]);
			case 'load':
				return draw([[get('load', '', 'load'), (d) => loadChart(d, tr)]]);
			case 'network':
				if (!insts.iface) break;
				return draw([
					[get('interface', insts.iface, 'if_octets'), (d) => trafficChart(d, tr, false)],
					[get('interface', insts.iface, 'if_packets'), (d) => trafficChart(d, tr, true)],
				]);
			case 'ping':
				return draw([
					[get('ping', '', 'ping'), (d) => pingChart(d, tr, false)],
					[get('ping', '', 'ping_droprate'), (d) => pingChart(d, tr, true)],
				]);
			case 'disk':
				if (!insts.mount) break;
				return draw([[get('df', insts.mount, 'df_complex'), (d) => dfChart(d, tr)]]);
			case 'thermal':
				return draw(
					insts.all
						.slice(0, 8)
						.map((i) => [get('thermal', i), (d) => thermalChart(d, tr)]),
				);
		}
		return { charts: [], failed: false };
	}

	onMount(() => poll(refreshSources, 15_000));

	$effect(() => {
		const g = active;
		const since = range;
		const ctx = { iface, mount, all: instances(GROUP_PLUGIN[active]) };
		// restart when the instances change, not on every source refresh
		void key;
		if (!groups.length) return;
		charts = null;
		let current = true;
		const stop = poll(async () => {
			const result = await build(g, since, ctx);
			// An answer for the previous choice can arrive after the new one was made.
			if (current) ({ charts, failed } = result);
		}, REFRESH[since] ?? 15_000);
		return () => {
			current = false;
			stop();
		};
	});

	const options = (values: readonly (string | number)[], label: (value: string) => string) =>
		values.map((v) => ({ value: String(v), label: label(String(v)) }));
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if !rrdtool}
	<Alert kind="warning" testid="stat-no-rrdtool"
		>{t('statistics.missing_module', { pkg: 'rrdtool1' })}</Alert
	>
{/if}
{#if src && !groups.length}
	<Alert testid="stat-nodata">
		{t(src.datadir ? 'statistics.no_data' : 'statistics.no_datadir')}
	</Alert>
{:else if src}
	<div class="flex flex-wrap items-center gap-x-5 gap-y-2" data-testid="stat-toolbar">
		<Select
			inline
			label={t('statistics.show')}
			value={active}
			options={options(groups, (g) => t(`statistics.group.${g}`))}
			onchange={(v) => (group = v)}
			testid="stat-group"
		/>
		{#if active === 'network' && ifaces.length}
			<Select
				inline
				label={t('statistics.interface')}
				bind:value={iface}
				options={options(ifaces, (i) => i)}
				testid="stat-iface"
			/>
		{:else if active === 'disk' && mounts.length}
			<Select
				inline
				label={t('statistics.mount')}
				bind:value={mount}
				options={options(mounts, mountName)}
				testid="stat-mount"
			/>
		{/if}
		<Select
			inline
			label={t('statistics.range')}
			value={String(range)}
			options={options(RANGES, (s) => t(`statistics.range.${s}`))}
			onchange={(v) => (range = Number(v))}
			testid="stat-range"
		/>
	</div>
	{#if !charts}
		<Loading />
	{:else if !charts.some((c) => c.times.length)}
		<Alert testid="stat-empty">
			{t(failed ? 'statistics.read_failed' : 'statistics.waiting')}
		</Alert>
	{:else}
		<div
			class="grid gap-4 {charts.length > 1 ? 'xl:grid-cols-2' : ''}"
			data-testid="stat-charts"
		>
			{#each charts as c (c.id)}
				{@const plot = plotted(c)}
				<Section title={c.title}>
					<LineChart
						title={c.title}
						times={c.times}
						series={plot.series}
						windowMs={c.windowMs}
						format={(v) => FORMAT[c.unit](v * plot.divisor)}
						tickFormat={tick(c, plot.prefix)}
						yMaxAtLeast={c.yMaxAtLeast ?? 0}
						area={c.area ?? false}
						testid="stat-chart-{c.id}"
					/>
				</Section>
			{/each}
		</div>
	{/if}
{:else if !error}
	<Loading />
{/if}
