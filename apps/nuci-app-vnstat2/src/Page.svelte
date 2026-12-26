<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Status → vnStat traffic: service state, recorded traffic per interface as a
	table and as vnStat's own graphs, the monitored interfaces (uci vnstat) and
	the recorded data.
-->
<script lang="ts">
	import { Eraser, Plus, Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		DataTable,
		DynamicList,
		formatBytes,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		Select,
		ServiceControls,
		StatTile,
		Tabs,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		getGraph,
		getStatus,
		getTraffic,
		removeInterface,
		resetInterface,
		runService,
		type VnstatStatus,
		type VnstatTraffic,
		type VnstatTrafficEntry,
	} from './api';
	import { formatPeriod, GRAPHS, ifaceName, PERIODS, type Graph, type Period } from './vnstat2';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	let tab = $state('traffic');
	let status = $state<VnstatStatus | null>(null);
	let busy = $state(false);
	let error = $state('');

	const writable = $derived(host.uci.canWrite('vnstat'));
	const canControl = $derived(host.hasAccess('nuci-app-vnstat2', 'write'));
	const working = $derived(busy || uci.busy || !!status?.job.running);
	const section = $derived(
		uci.isLoaded('vnstat') ? uci.sections('vnstat', 'vnstat')[0]?.['.name'] : undefined,
	);
	const monitored = $derived(section ? asList(uci.getBase('vnstat', section, 'interface')) : []);

	const recorded = $derived(status?.db_interfaces ?? []);
	let chosen = $state('');
	const iface = $derived(recorded.includes(chosen) ? chosen : (recorded[0] ?? ''));
	let period = $state<Period>('day');
	let graph = $state<Graph>('s');

	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	async function act(task: () => Promise<unknown>) {
		busy = true;
		try {
			await task();
			await refresh();
			await load();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) => act(() => runService(host, action));

	// The table and the graph follow the interface, the period and the theme.
	let traffic = $state<VnstatTraffic | null>(null);
	let picture = $state('');
	let loading = $state(false);
	// Also right while the page follows the system and has no theme of its own.
	const isDark = () => getComputedStyle(document.documentElement).colorScheme === 'dark';
	let dark = $state(isDark());
	let latest = 0;

	async function load() {
		const request = ++latest;
		if (!iface || tab === 'settings') return;
		loading = true;
		try {
			if (tab === 'traffic') {
				const found = await getTraffic(host, iface, period);
				if (request === latest) traffic = found;
			} else {
				const { available, png_base64 } = await getGraph(host, iface, graph, dark);
				if (request === latest)
					picture = available ? `data:image/png;base64,${png_base64}` : '';
			}
		} catch (e) {
			if (request === latest) toasts.error(message(e));
		} finally {
			if (request === latest) loading = false;
		}
	}
	$effect(() => {
		void [tab, iface, period, graph, dark];
		void load();
	});

	onMount(() => {
		host.uci.load('vnstat').catch((e) => (error = message(e)));
		const update = () => (dark = isDark());
		const themes = new MutationObserver(update);
		themes.observe(document.documentElement, { attributeFilter: ['data-theme'] });
		const system = matchMedia('(prefers-color-scheme: dark)');
		system.addEventListener('change', update);
		const stops = [poll(refresh, 3000), poll(load, 60_000)];
		return () => {
			themes.disconnect();
			system.removeEventListener('change', update);
			for (const stop of stops) stop();
		};
	});

	const rows = $derived(
		// The newest entry first; the top days are in order already.
		traffic && period !== 'top' ? [...traffic.entries].reverse() : (traffic?.entries ?? []),
	);

	// Recorded traffic cannot be brought back: ask first.
	let question = $state<{ iface: string; remove: boolean } | null>(null);
	const verb = $derived(t(question?.remove ? 'app.vnstat2.delete' : 'app.vnstat2.reset'));

	function confirmed() {
		const q = question;
		question = null;
		if (q) void act(() => (q.remove ? removeInterface : resetInterface)(host, q.iface));
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.vnstat2.subtitle')}>
	{#if status}
		<ServiceControls
			testid="vnstat2"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={working}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each status?.instances ?? [] as inst (inst.name)}
					{#if inst.pid}<Badge mono>{t('app.vnstat2.pid', { pid: inst.pid })}</Badge>{/if}
				{/each}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	tabs={[
		{ id: 'traffic', label: t('app.vnstat2.tab_traffic') },
		{ id: 'graphs', label: t('app.vnstat2.tab_graphs') },
		{ id: 'settings', label: t('app.vnstat2.tab_settings') },
	]}
	bind:active={tab}
>
	{#snippet children(active)}
		{#if active === 'settings'}
			{@render settings()}
		{:else}
			<Section
				title={t(
					active === 'traffic' ? 'app.vnstat2.traffic_title' : 'app.vnstat2.graph_title',
				)}
			>
				{#if iface}
					<div class="flex flex-wrap items-center gap-x-6 gap-y-3">
						<Select
							inline
							label={t('app.vnstat2.interface')}
							value={iface}
							options={recorded.map((value) => ({ value, label: value }))}
							onchange={(v) => (chosen = v)}
							testid="vnstat2-iface"
						/>
						{#if active === 'traffic'}
							<Select
								inline
								label={t('app.vnstat2.period')}
								bind:value={period}
								options={PERIODS.map((value) => ({
									value,
									label: t(`app.vnstat2.period_${value}`),
								}))}
								testid="vnstat2-period"
							/>
						{:else}
							<Select
								inline
								label={t('app.vnstat2.period')}
								bind:value={graph}
								options={GRAPHS.map((value) => ({
									value,
									label: t(`app.vnstat2.mode_${value}`),
								}))}
								testid="vnstat2-graph"
							/>
						{/if}
					</div>
					{#if active === 'traffic'}
						{@render amounts()}
					{:else}
						{@render drawing()}
					{/if}
				{:else if status}
					<Alert testid="vnstat2-no-data">{t('app.vnstat2.no_data')}</Alert>
				{:else if !error}
					<Loading />
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>

{#snippet amounts()}
	{#if traffic}
		<div class="grid gap-3 sm:grid-cols-3">
			<StatTile label={t('app.vnstat2.total_rx')} value={formatBytes(traffic.total.rx)} />
			<StatTile label={t('app.vnstat2.total_tx')} value={formatBytes(traffic.total.tx)} />
			<StatTile
				label={t('app.vnstat2.total_all')}
				value={formatBytes(traffic.total.rx + traffic.total.tx)}
				testid="vnstat2-total"
			/>
		</div>
		<DataTable
			testid="vnstat2-entries"
			{rows}
			rowKey={(e) => formatPeriod(e, traffic?.period ?? 'day', host.locale)}
			columns={[
				{ key: 'when', label: t('app.vnstat2.period') },
				{ key: 'rx', label: t('app.vnstat2.col_rx'), align: 'right' },
				{ key: 'tx', label: t('app.vnstat2.col_tx'), align: 'right' },
				{ key: 'total', label: t('app.vnstat2.col_total'), align: 'right' },
			]}
			empty={t('app.vnstat2.no_entries')}
			{cell}
		/>
	{:else if loading}
		<Loading />
	{/if}
{/snippet}

{#snippet cell(e: VnstatTrafficEntry, column: { key: string })}
	{#if column.key === 'when'}
		{formatPeriod(e, traffic?.period ?? 'day', host.locale)}
	{:else}
		{formatBytes(column.key === 'rx' ? e.rx : column.key === 'tx' ? e.tx : e.rx + e.tx)}
	{/if}
{/snippet}

{#snippet drawing()}
	{#if picture}
		<!-- The labels are part of the picture: scrolled on phones, not shrunk. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="overflow-x-auto"
			role="region"
			tabindex="0"
			aria-label={t('app.vnstat2.graph_title')}
		>
			<img
				src={picture}
				alt={t('app.vnstat2.graph_alt', { iface, period: t(`app.vnstat2.mode_${graph}`) })}
				class="max-w-none"
				data-testid="vnstat2-graph-img"
			/>
		</div>
	{:else if loading}
		<Loading />
	{:else}
		<Alert>{t('app.vnstat2.graph_unavailable')}</Alert>
	{/if}
{/snippet}

{#snippet settings()}
	{#if uci.isLoaded('vnstat')}
		<Section title={t('app.vnstat2.monitored')} description={t('app.vnstat2.monitored_help')}>
			{#if section}
				<DynamicList
					label={t('app.vnstat2.interfaces')}
					uci="vnstat.{section}.interface"
					validate={ifaceName}
					placeholder="br-lan"
					testid="vnstat2-interfaces"
				/>
			{:else if writable}
				<div>
					<Button icon={Plus} onclick={() => uci.add('vnstat', 'vnstat')}
						>{t('app.vnstat2.add_iface')}</Button
					>
				</div>
			{/if}
		</Section>
	{/if}
	<Section title={t('app.vnstat2.database')} description={t('app.vnstat2.database_help')}>
		{#if status?.volatile}
			<Alert testid="vnstat2-volatile">{t('app.vnstat2.volatile')}</Alert>
		{/if}
		<DataTable
			testid="vnstat2-database"
			rows={recorded.map((name) => ({ name, listed: monitored.includes(name) }))}
			rowKey={(r) => r.name}
			columns={[
				{ key: 'name', label: t('app.vnstat2.interface'), mono: true },
				{ key: 'listed', label: t('app.vnstat2.state') },
				{ key: 'actions', label: '', align: 'right' },
			]}
			empty={t('app.vnstat2.no_db_ifaces')}
			cell={databaseCell}
		/>
	</Section>
{/snippet}

{#snippet databaseCell(r: { name: string; listed: boolean }, column: { key: string })}
	{#if column.key === 'name'}
		{r.name}
	{:else if column.key === 'listed'}
		{t(r.listed ? 'app.vnstat2.state_listed' : 'app.vnstat2.state_unlisted')}
	{:else if canControl}
		<Button
			kind="ghost"
			size="xs"
			icon={Eraser}
			label={t('app.vnstat2.reset_name', { name: r.name })}
			disabled={working}
			onclick={() => (question = { iface: r.name, remove: false })}
		/>
		<!-- The service would add a monitored interface again. -->
		{#if !r.listed}
			<Button
				kind="ghost-danger"
				size="xs"
				icon={Trash2}
				label={t('ui.delete_entry', { name: r.name })}
				disabled={working}
				onclick={() => (question = { iface: r.name, remove: true })}
			/>
		{/if}
	{/if}
{/snippet}

<Modal open={!!question} title={verb} onclose={() => (question = null)} testid="vnstat2-confirm">
	<p>
		{t(question?.remove ? 'app.vnstat2.confirm_delete' : 'app.vnstat2.confirm_reset', {
			name: question?.iface ?? '',
		})}
	</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (question = null)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={confirmed} testid="vnstat2-confirm-yes">{verb}</Button>
	{/snippet}
</Modal>
