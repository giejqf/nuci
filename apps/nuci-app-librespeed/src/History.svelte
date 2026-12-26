<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { getLocale, t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		Fields,
		formatDateTime,
		formatNumber,
		LineChart,
		Loading,
		Section,
		Select,
		type Series,
	} from '@nuci/ui';
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import { metrics, type Entry, type History, type librespeedApi, type Metric } from './api';
	import { formatMbps, formatMs, metricText } from './format';
	import { comparison, entryTime, filterHistory, statistics } from './model';

	interface Props {
		api: ReturnType<typeof librespeedApi>;
		/** End of the last test: a new one adds an entry. */
		finished: number | undefined;
	}
	let { api, finished }: Props = $props();

	const PAGE = 20;
	const RANGES = ['3600', '86400', '604800', '2592000', '7776000', '31536000', '0'];
	const none: History = { resolution: 'raw', entries: [] };

	let range = $state('604800');
	let history = $state.raw<History | null>(null);
	let previous = $state.raw<History>(none);
	let error = $state('');
	let server = $state('');
	let iface = $state('');
	let chosen = $state(0);

	const rows = $derived(filterHistory(history?.entries ?? [], server, iface));
	const prior = $derived(filterHistory(previous.entries, server, iface));
	const pages = $derived(Math.max(1, Math.ceil(rows.length / PAGE)));
	const page = $derived(Math.min(chosen, pages - 1));
	const shown = $derived(rows.toReversed().slice(page * PAGE, (page + 1) * PAGE));
	const times = $derived(rows.map((r) => entryTime(r) * 1000));
	const windowMs = $derived(Math.max(60_000, (times.at(-1) ?? 0) - (times[0] ?? 0)));

	// Reloads when the range changes and after every test.
	$effect(() => {
		void finished;
		const seconds = Number(range);
		const now = Math.floor(Date.now() / 1000);
		let current = true;
		Promise.all([
			api.history(seconds ? now - seconds : 0),
			seconds ? api.history(now - 2 * seconds, now - seconds) : none,
		]).then(
			([h, p]) => {
				if (!current) return;
				[history, previous] = [h, p];
				error = '';
			},
			(e) => current && (error = String((e as Error).message ?? e)),
		);
		return () => (current = false);
	});

	function choices(names: (string | undefined)[]) {
		const known = [...new Set(names.filter((n) => n !== undefined && n !== ''))].sort();
		return [
			{ value: '', label: t('lspeed.all') },
			...known.map((value) => ({ value: value!, label: value! })),
		];
	}

	const series = (group: Metric[]): Series[] =>
		group.map((metric, i) => ({
			id: metric,
			label: t(`lspeed.${metric}`),
			slot: (i + 1) as 1 | 2,
			values: rows.map((r) => r[metric] ?? null),
		}));

	function change(metric: Metric): string {
		const v = comparison(rows, prior, metric, history?.resolution === previous.resolution);
		return v === null
			? '—'
			: v.toLocaleString(getLocale(), {
					style: 'percent',
					maximumFractionDigits: 0,
					signDisplay: 'exceptZero',
				});
	}

	const when = (row: Entry) =>
		history?.resolution === '1d'
			? new Date(entryTime(row) * 1000).toLocaleDateString(getLocale())
			: formatDateTime(entryTime(row));

	const summary = $derived(
		metrics.map((metric) => ({
			metric,
			stats: statistics(rows, metric),
			change: change(metric),
		})),
	);
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if history?.truncated || (history?.entries.length ?? 0) >= 5000}
	<Alert>{t('lspeed.limit')}</Alert>
{/if}

<Section title={t('lspeed.summary')} description={t('lspeed.history_help')}>
	<Fields columns={3}>
		<Select
			label={t('lspeed.range')}
			bind:value={range}
			options={RANGES.map((value) => ({ value, label: t(`lspeed.range_${value}`) }))}
			onchange={() => {
				server = iface = '';
				chosen = 0;
			}}
			testid="lspeed-range"
		/>
		<Select
			label={t('lspeed.server')}
			bind:value={server}
			options={choices(history?.entries.map((r) => r.server?.name) ?? [])}
			onchange={() => (chosen = 0)}
			testid="lspeed-server-filter"
		/>
		<Select
			label={t('lspeed.interface')}
			bind:value={iface}
			options={choices(history?.entries.map((r) => r.interface) ?? [])}
			onchange={() => (chosen = 0)}
			testid="lspeed-interface-filter"
		/>
	</Fields>
	{#if history}
		<DataTable
			columns={[
				{ key: 'metric', label: t('lspeed.metric') },
				{ key: 'min', label: t('lspeed.minimum'), align: 'right' },
				{ key: 'avg', label: t('lspeed.average'), align: 'right' },
				{ key: 'max', label: t('lspeed.maximum'), align: 'right' },
				{ key: 'change', label: t('lspeed.comparison'), align: 'right' },
			]}
			rows={summary}
			rowKey={(row) => row.metric}
			testid="lspeed-summary"
		>
			{#snippet cell(row, column)}
				{#if column.key === 'metric'}
					{t(`lspeed.${row.metric}`)}
				{:else if column.key === 'change'}
					{row.change}
				{:else}
					{metricText(row.metric, row.stats?.[column.key as 'min' | 'avg' | 'max'])}
				{/if}
			{/snippet}
		</DataTable>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if rows.length > 1}
	<Section title={t('lspeed.speeds')}>
		<LineChart
			title={t('lspeed.speeds')}
			{times}
			{windowMs}
			series={series(['download_mbps', 'upload_mbps'])}
			format={formatMbps}
			tickFormat={(v) => formatNumber(v, 1)}
			testid="lspeed-speed-chart"
		/>
	</Section>
	<Section title={t('lspeed.latency')}>
		<LineChart
			title={t('lspeed.latency')}
			{times}
			{windowMs}
			series={series(['ping_ms', 'jitter_ms'])}
			format={formatMs}
			tickFormat={formatMs}
			testid="lspeed-latency-chart"
		/>
	</Section>
{/if}

{#if history}
	<Section
		title={t('lspeed.tests')}
		description={t(history.resolution === '1d' ? 'lspeed.daily' : 'lspeed.raw')}
	>
		<DataTable
			columns={[
				{ key: 'epoch', label: t('lspeed.time') },
				{ key: 'interface', label: t('lspeed.interface') },
				{ key: 'server', label: t('lspeed.server') },
				...metrics.map((key) => ({
					key,
					label: t(`lspeed.${key}`),
					align: 'right' as const,
				})),
			]}
			rows={shown}
			rowKey={(row) => rows.indexOf(row)}
			empty={t('lspeed.no_history')}
			testid="lspeed-history-table"
		>
			{#snippet cell(row: Entry, column)}
				{#if column.key === 'epoch'}
					{when(row)}
				{:else if column.key === 'server'}
					{row.server?.name ?? '—'}
				{:else if column.key === 'interface'}
					{row.interface ?? '—'}
				{:else}
					{metricText(column.key as Metric, row[column.key as Metric])}
				{/if}
			{/snippet}
		</DataTable>
		{#if pages > 1}
			<div class="flex flex-wrap items-center justify-end gap-2">
				<span class="text-sm" data-testid="lspeed-page"
					>{t('lspeed.page', { page: page + 1, pages })}</span
				>
				<Button
					kind="ghost"
					size="xs"
					icon={ChevronLeft}
					label={t('lspeed.previous')}
					disabled={page === 0}
					onclick={() => (chosen = page - 1)}
					testid="lspeed-prev"
				/>
				<Button
					kind="ghost"
					size="xs"
					icon={ChevronRight}
					label={t('lspeed.next')}
					disabled={page + 1 >= pages}
					onclick={() => (chosen = page + 1)}
					testid="lspeed-next"
				/>
			</div>
		{/if}
	</Section>
{/if}
