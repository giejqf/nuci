<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		formatDateTime,
		formatDuration,
		formatRate,
		Meter,
		Section,
		Select,
		Stat,
		StatTile,
	} from '@nuci/ui';
	import { ExternalLink, Gauge, Square } from '@lucide/svelte';
	import { metrics, type Config, type Entry, type Links, type Status } from './api';
	import { metricText } from './format';
	import { safeShare } from './model';

	interface Props {
		status: Status;
		config: Config;
		links: Links;
		result: Entry;
		canRun: boolean;
		onstart: (iface: string) => Promise<void>;
		onstop: () => Promise<void>;
	}
	let { status, config, links, result, canRun, onstart, onstop }: Props = $props();

	let chosen = $state('');
	let busy = $state(false);

	const interfaces = $derived([...new Set([config.interface, ...(links.links ?? [])])]);
	const iface = $derived(interfaces.includes(chosen) ? chosen : config.interface);
	const failures = $derived(status.failures ?? []);
	const phase = $derived(
		['download', 'upload', 'ping'].includes(status.phase ?? '')
			? `lspeed.phase_${status.phase}`
			: 'lspeed.preparing',
	);
	const schedules = $derived(config.schedules ?? []);
	const share = $derived(safeShare(result.share));

	async function act(action: () => Promise<void>) {
		busy = true;
		await action();
		busy = false;
	}
</script>

{#if !status.running && status.last_error === 'stopped'}
	<Alert>{t('lspeed.stopped')}</Alert>
{:else if !status.running && status.last_error && !failures.length}
	<Alert kind="error" testid="lspeed-native-error">{status.last_error}</Alert>
{/if}
{#each failures as failure (failure.interface)}
	<Alert kind="error" testid="lspeed-native-error"
		>{t('lspeed.failure', {
			interface: failure.interface,
			date: formatDateTime(failure.finished),
			message: failure.error,
		})}</Alert
	>
{/each}

<Section title={t('lspeed.measurement')} description={t('lspeed.saturates')} testid="lspeed-ready">
	{#if canRun}
		<div class="flex flex-wrap items-center gap-2">
			<Select
				inline
				label={t('lspeed.interface')}
				value={iface}
				options={interfaces.map((value) => ({ value, label: value }))}
				readonly={status.running}
				onchange={(v) => (chosen = v)}
				testid="lspeed-interface"
			/>
			{#if status.running}
				<Button
					icon={Square}
					busy={busy || !status.pid}
					onclick={() => act(onstop)}
					testid="lspeed-stop">{t('lspeed.stop')}</Button
				>
			{:else}
				<Button
					kind="primary"
					icon={Gauge}
					{busy}
					onclick={() => act(() => onstart(iface))}
					testid="lspeed-start">{t('lspeed.start')}</Button
				>
			{/if}
		</div>
	{/if}
	{#if status.running}
		<dl data-testid="lspeed-progress">
			<Meter
				label={t(phase)}
				value={(status.progress ?? 0) / 100}
				text={[
					status.interface,
					formatDuration(status.elapsed ?? 0),
					status.mbps == null ? '' : formatRate(status.mbps * 125000),
				]
					.filter(Boolean)
					.join(' · ')}
			/>
		</dl>
	{/if}
</Section>

<Section title={t('lspeed.result')}>
	{#if result.finished}
		<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
			{#each metrics as metric (metric)}
				<StatTile
					label={t(`lspeed.${metric}`)}
					value={metricText(metric, result[metric])}
					testid="lspeed-result-{metric}"
				/>
			{/each}
		</div>
		<dl class="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
			<Stat label={t('lspeed.time')} value={formatDateTime(result.finished)} />
			<Stat label={t('lspeed.interface')} value={result.interface} />
			<Stat label={t('lspeed.server')} value={result.server?.name || result.server?.url} />
			<Stat
				label={t('lspeed.protocol')}
				value={[result.proto?.toUpperCase(), result.family?.replace('ip', 'IP')]
					.filter(Boolean)
					.join(', ')}
			/>
			{#if result.client?.ip}
				<Stat label={t('lspeed.client')} value={result.client.ip} />
			{/if}
			{#if result.client?.org}
				<Stat label={t('lspeed.provider')} value={result.client.org} />
			{/if}
		</dl>
		{#if share}
			<div>
				<Button icon={ExternalLink} href={share} external>{t('lspeed.view_result')}</Button>
			</div>
		{/if}
	{:else}
		<p>{t('lspeed.no_result')}</p>
	{/if}
</Section>

{#if schedules.length}
	<Section title={t('lspeed.schedule')}>
		<DataTable
			columns={[
				{ key: 'interface', label: t('lspeed.interface') },
				{ key: 'interval', label: t('lspeed.field_schedule_interval') },
				{ key: 'next', label: t('lspeed.next_runs') },
			]}
			rows={schedules}
			rowKey={(row) => row.interface}
			testid="lspeed-schedules"
		>
			{#snippet cell(row, column)}
				{#if column.key === 'interface'}
					{row.interface}
				{:else if column.key === 'interval'}
					{t(`lspeed.option_${row.interval}`)}
				{:else}
					<div>
						{#each row.next_runs as run (run)}
							<div>{formatDateTime(run)}</div>
						{:else}—{/each}
					</div>
				{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}
