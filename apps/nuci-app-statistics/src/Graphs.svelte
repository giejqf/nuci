<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	The graphs: one tab per kind of data collectd has stored (nuci.statistics
	sources), drawn with @nuci/ui's LineChart from `nuci.statistics series`.
	Only the visible tab is read, and only while the document is visible.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { getLocale, t } from '@nuci/i18n';
	import {
		compact,
		formatBytes,
		formatRate,
		LineChart,
		poll,
		Select,
		Tabs,
		toasts,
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
		RANGES,
		REFRESH,
		thermalChart,
		trafficChart,
		type ChartModel,
		type GroupId,
		type Unit,
	} from './graphs';

	let { host }: { host: HostContext } = $props();
	const api = $derived(statisticsApi(host));

	let src = $state<Sources | null>(null);
	let range = $state(3600);
	let group = $state<GroupId>('cpu');
	let iface = $state('');
	let mount = $state('');
	let charts = $state<ChartModel[]>([]);
	let failed = $state(false);

	const instances = (plugin: string): string[] =>
		(src?.sources ?? []).filter((s) => s.plugin === plugin).map((s) => s.instance);
	const groups = $derived(GROUPS.filter((g) => instances(GROUP_PLUGIN[g]).length > 0));
	// A primitive key: the poll below restarts only when the data sets change.
	const key = $derived((src?.sources ?? []).map((s) => `${s.plugin}:${s.instance}`).join(' '));
	const ifaces = $derived(instances('interface'));
	const mounts = $derived(instances('df'));
	const active = $derived(groups.includes(group) ? group : (groups[0] ?? 'cpu'));

	$effect(() => {
		// the bound tab can name a group whose data disappeared
		if (active !== group) group = active;
	});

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
	const num = (v: number, digits: number) =>
		v.toLocaleString(getLocale(), { maximumFractionDigits: digits });
	const FORMAT: Record<Unit, (v: number) => string> = {
		bytes: (v) => formatBytes(v),
		rate: (v) => formatRate(v),
		percent: (v) => `${num(v, 1)} %`,
		number: (v) => num(v, 2),
		ms: (v) => `${num(v, 2)} ms`,
		celsius: (v) => `${num(v, 1)} °C`,
		pps: (v) => `${num(v, 1)} pkt/s`,
	};
	const TICK: Record<Unit, (v: number) => string> = {
		bytes: compact,
		rate: (v) => compact(v * 8),
		percent: (v) => `${compact(v)}%`,
		number: compact,
		ms: compact,
		celsius: compact,
		pps: compact,
	};

	async function refreshSources() {
		try {
			src = await api.sources();
		} catch {
			// best effort: the next round tries again
		}
	}

	async function build(
		g: GroupId,
		since: number,
		insts: { iface: string; mount: string; all: string[] },
	): Promise<ChartModel[]> {
		const q = { since, points: 240 };
		const get = (plugin: string, instance: string, type?: string): Promise<SeriesData> =>
			api.series({ plugin, instance, type, ...q });
		// Charts whose data could be read; failed = none of them could
		const settled = async (jobs: Promise<SeriesData>[]): Promise<SeriesData[]> => {
			const res = await Promise.allSettled(jobs);
			const ok: SeriesData[] = [];
			for (const r of res) if (r.status === 'fulfilled') ok.push(r.value);
			failed = ok.length === 0 && res.length > 0;
			return ok;
		};
		switch (g) {
			case 'cpu':
				return (await settled(insts.all.slice(0, 8).map((i) => get('cpu', i)))).map((d) =>
					cpuChart(d, tr),
				);
			case 'memory':
				return (await settled([get('memory', '', 'memory')])).map((d) =>
					memoryChart(d, tr),
				);
			case 'load':
				return (await settled([get('load', '', 'load')])).map((d) => loadChart(d, tr));
			case 'network': {
				if (!insts.iface) return [];
				const [o, p] = await settled([
					get('interface', insts.iface, 'if_octets'),
					get('interface', insts.iface, 'if_packets'),
				]);
				return [o && trafficChart(o, tr, false), p && trafficChart(p, tr, true)].filter(
					(c): c is ChartModel => !!c,
				);
			}
			case 'ping': {
				const [a, b] = await settled([
					get('ping', '', 'ping'),
					get('ping', '', 'ping_droprate'),
				]);
				return [a && pingChart(a, tr, false), b && pingChart(b, tr, true)].filter(
					(c): c is ChartModel => !!c,
				);
			}
			case 'disk':
				return insts.mount
					? (await settled([get('df', insts.mount, 'df_complex')])).map((d) =>
							dfChart(d, tr),
						)
					: [];
			case 'thermal':
				return (await settled(insts.all.slice(0, 8).map((i) => get('thermal', i)))).map(
					(d) => thermalChart(d, tr),
				);
		}
	}

	onMount(() => poll(refreshSources, 15_000));

	$effect(() => {
		const g = active;
		const since = range;
		const ctx = { iface, mount, all: instances(GROUP_PLUGIN[active]) };
		// restart when the instances change, not on every source refresh
		void key;
		if (!groups.length) return;
		return poll(async () => {
			try {
				charts = await build(g, since, ctx);
			} catch (e) {
				toasts.error(String((e as Error)?.message ?? e));
			}
		}, REFRESH[since] ?? 15_000);
	});

	const rangeLabel = (s: number) => t(`statistics.range.${s}`);
	const tabs = $derived(groups.map((g) => ({ id: g, label: t(`statistics.group.${g}`) })));
</script>

{#if src && groups.length === 0}
	<p class="text-sm" data-testid="stat-nodata">{t('statistics.no_data')}</p>
{:else if src}
	<div class="flex flex-wrap items-end gap-3">
		<div class="min-w-48">
			<Select
				label={t('statistics.range')}
				value={String(range)}
				options={RANGES.map((s) => ({ value: String(s), label: rangeLabel(s) }))}
				onchange={(v) => (range = Number(v))}
				testid="stat-range"
			/>
		</div>
		{#if active === 'network' && ifaces.length}
			<div class="min-w-48">
				<Select
					label={t('statistics.interface')}
					bind:value={iface}
					options={ifaces.map((i) => ({ value: i, label: i }))}
					testid="stat-iface"
				/>
			</div>
		{:else if active === 'disk' && mounts.length}
			<div class="min-w-48">
				<Select
					label={t('statistics.mount')}
					bind:value={mount}
					options={mounts.map((m) => ({ value: m, label: mountName(m) }))}
					testid="stat-mount"
				/>
			</div>
		{/if}
	</div>
	<Tabs {tabs} bind:active={group}>
		<div class="grid gap-4 pt-3 lg:grid-cols-2" data-testid="stat-charts">
			{#each charts as c (c.id)}
				<div class="flex min-w-0 flex-col gap-2">
					<h3 class="text-sm font-semibold">{c.title}</h3>
					<LineChart
						title={c.title}
						times={c.times}
						series={c.series}
						windowMs={c.windowMs}
						format={FORMAT[c.unit]}
						tickFormat={TICK[c.unit]}
						yMaxAtLeast={c.yMaxAtLeast ?? 0}
						area={c.area ?? false}
						testid="stat-chart-{c.id}"
					/>
				</div>
			{:else}
				<p class="text-sm" data-testid="stat-empty">
					{failed ? t('statistics.read_failed') : t('statistics.waiting')}
				</p>
			{/each}
		</div>
	</Tabs>
{:else}
	<span class="loading loading-spinner" role="status" aria-label={t('statistics.loading')}></span>
{/if}
