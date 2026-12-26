<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Status → Traffic usage: nlbwmon's accounting per client and protocol for
	the current or an archived period, and its settings (uci nlbwmon, staged
	in the host).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { ListTree } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatBytes,
		formatNumber,
		formatPercent,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		Select,
		StatTile,
		Tabs,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { nlbwmonApi, type Client, type Counters, type Traffic } from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(nlbwmonApi(host));
	const S = 'nlbwmon.@nlbwmon[0]';

	let periods = $state<string[]>([]);
	let period = $state('');
	let traffic = $state<Traffic | null>(null);
	let error = $state('');
	let selected = $state<string | null>(null);
	let detail = $state(false);
	let tab = $state('clients');

	const total = $derived(
		(traffic?.clients ?? []).reduce(
			(s, c) => ({
				rx: s.rx + c.rx_bytes,
				tx: s.tx + c.tx_bytes,
				conns: s.conns + c.conns,
			}),
			{ rx: 0, tx: 0, conns: 0 },
		),
	);
	const client = $derived(traffic?.clients.find((c) => c.mac === selected) ?? null);
	const volume = (c: Counters) => c.rx_bytes + c.tx_bytes;
	const share = (c: Counters) => (total.rx + total.tx ? volume(c) / (total.rx + total.tx) : 0);
	/** Short form for the tiles: 2,707,234 does not fit a phone's half width. */
	const short = (n: number) =>
		n < 1e5
			? formatNumber(n)
			: n.toLocaleString(host.locale, { notation: 'compact', maximumFractionDigits: 1 });
	const duration = (v: string) =>
		!v || /^[0-9]+[smhd]?$/.test(v) ? null : 'nlbw.duration_invalid';
	const name = (c: Client) => c.hostname || c.ips[0] || c.mac;

	const dateFmt = $derived(new Intl.DateTimeFormat(host.locale, { dateStyle: 'medium' }));
	const formatPeriod = (p: string) => dateFmt.format(new Date(`${p}T00:00:00`));

	/** Download, upload and connections: the same columns in every table. */
	const counters = $derived([
		{ key: 'rx_bytes', label: t('nlbw.download'), align: 'right' as const, sortable: true },
		{ key: 'tx_bytes', label: t('nlbw.upload'), align: 'right' as const, sortable: true },
		{ key: 'conns', label: t('nlbw.connections'), align: 'right' as const, sortable: true },
	]);
	const shareColumn = $derived({
		key: 'total',
		label: t('nlbw.share'),
		align: 'right' as const,
		sortable: true,
		value: volume,
	});

	async function refresh() {
		const wanted = period;
		try {
			const [list, data] = await Promise.all([api.periods(), api.data(wanted || undefined)]);
			if (wanted !== period) return; // another period was chosen meanwhile
			periods = list.periods;
			traffic = data;
			error = '';
		} catch (e) {
			if (wanted === period) error = String((e as Error)?.message ?? e);
		}
	}

	function choose(p: string) {
		period = p;
		traffic = null;
		void refresh();
	}

	onMount(() => {
		host.uci.load('nlbwmon').catch((e) => (error = String((e as Error)?.message ?? e)));
		return poll(refresh, 10_000);
	});
</script>

{#snippet counter(c: Counters, key: string)}
	{#if key === 'rx_bytes'}{formatBytes(c.rx_bytes)}
	{:else if key === 'tx_bytes'}{formatBytes(c.tx_bytes)}
	{:else if key === 'total'}{formatPercent(share(c), 1)}
	{:else}{formatNumber(c.conns)}{/if}
{/snippet}

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if traffic && !traffic.running}<Alert kind="warning">{t('nlbw.not_running')}</Alert>{/if}

<Section title={t('nlbw.summary')} description={t('nlbw.help')} testid="nlbw-summary">
	{#snippet actions()}
		{#if traffic}
			<Badge kind={traffic.running ? 'success' : 'neutral'} testid="nlbw-state"
				>{t(traffic.running ? 'nlbw.running' : 'nlbw.stopped')}</Badge
			>
		{/if}
	{/snippet}
	<Fields>
		<Select
			label={t('nlbw.period')}
			options={[
				{ value: '', label: t('nlbw.current') },
				...periods.map((p) => ({
					value: p,
					label: t('nlbw.since', { date: formatPeriod(p) }),
				})),
			]}
			value={period}
			onchange={choose}
			testid="nlbw-period"
		/>
	</Fields>
</Section>

<div class="grid gap-3 min-[360px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
	<StatTile
		label={t('nlbw.download')}
		value={traffic ? formatBytes(total.rx) : '—'}
		testid="nlbw-total-rx"
	/>
	<StatTile
		label={t('nlbw.upload')}
		value={traffic ? formatBytes(total.tx) : '—'}
		testid="nlbw-total-tx"
	/>
	<StatTile label={t('nlbw.connections')} value={traffic ? short(total.conns) : '—'} />
	<StatTile
		label={t('nlbw.clients')}
		value={traffic ? formatNumber(traffic.clients.length) : '—'}
	/>
</div>

<Section>
	<Tabs
		tabs={[
			{ id: 'clients', label: t('nlbw.by_client') },
			{ id: 'protocols', label: t('nlbw.by_protocol') },
		]}
		bind:active={tab}
	>
		{#snippet children(active)}
			{#if !traffic}
				{#if !error}<Loading />{/if}
			{:else if active === 'clients'}
				<DataTable
					testid="nlbw-clients"
					rows={traffic.clients}
					rowKey={(c) => c.mac}
					filter
					sortKey="total"
					sortDir="desc"
					empty={t('nlbw.no_data')}
					columns={[
						{
							key: 'host',
							label: t('nlbw.host'),
							sortable: true,
							value: (c) => [name(c), ...c.ips, c.mac].join(' '),
						},
						...counters,
						shareColumn,
						{ key: 'actions', label: '', align: 'right' },
					]}
				>
					{#snippet cell(c, col)}
						{#if col.key === 'host'}
							<div>
								{name(c)}
								{#each c.hostname ? c.ips : c.ips.slice(1) as ip (ip)}
									<div class="text-base-content/70 font-mono text-xs">{ip}</div>
								{/each}
								{#if name(c) !== c.mac}
									<div class="text-base-content/70 font-mono text-xs">
										{c.mac}
									</div>
								{/if}
							</div>
						{:else if col.key === 'actions'}
							<Button
								size="xs"
								kind="ghost"
								icon={ListTree}
								label={t('nlbw.client_protocols', { host: name(c) })}
								onclick={() => {
									selected = c.mac;
									detail = true;
								}}
								testid="nlbw-client"
							/>
						{:else}{@render counter(c, col.key)}{/if}
					{/snippet}
				</DataTable>
			{:else}
				<DataTable
					testid="nlbw-protocols"
					rows={traffic.protocols}
					rowKey={(p) => p.name}
					filter
					sortKey="total"
					sortDir="desc"
					empty={t('nlbw.no_data')}
					columns={[
						{ key: 'name', label: t('nlbw.protocol'), sortable: true },
						{
							key: 'clients',
							label: t('nlbw.clients'),
							align: 'right',
							sortable: true,
						},
						...counters,
						shareColumn,
					]}
				>
					{#snippet cell(p, col)}
						{#if col.key === 'name'}{p.name}
						{:else if col.key === 'clients'}{formatNumber(p.clients)}
						{:else}{@render counter(p, col.key)}{/if}
					{/snippet}
				</DataTable>
			{/if}
		{/snippet}
	</Tabs>
</Section>

{#if uci.isLoaded('nlbwmon') && uci.sections('nlbwmon', 'nlbwmon').length}
	<Section title={t('nlbw.settings')} description={t('nlbw.settings_help')}>
		<Fields>
			<TextField
				label={t('nlbw.interval')}
				uci="{S}.database_interval"
				description={t('nlbw.interval_help')}
				validate={(v) =>
					!v || /^-?([1-9]|[12][0-9]|3[01])$|^\d{4}-\d{2}-\d{2}\/\d{1,3}$/.test(v)
						? null
						: 'nlbw.interval_invalid'}
				testid="nlbw-interval"
			/>
			<TextField
				label={t('nlbw.refresh')}
				uci="{S}.refresh_interval"
				description={t('nlbw.duration_help')}
				validate={duration}
			/>
			<TextField
				label={t('nlbw.commit')}
				uci="{S}.commit_interval"
				description={t('nlbw.commit_help')}
				validate={duration}
			/>
			<TextField
				label={t('nlbw.directory')}
				uci="{S}.database_directory"
				description={t('nlbw.directory_help')}
				validate={(v) => (/^\/[A-Za-z0-9._/-]*$/.test(v) ? null : 'nlbw.directory_invalid')}
			/>
			<TextField
				label={t('nlbw.generations')}
				uci="{S}.database_generations"
				description={t('nlbw.generations_help')}
				validate={validators.integer(1, 1000)}
			/>
			<TextField
				label={t('nlbw.limit')}
				uci="{S}.database_limit"
				description={t('nlbw.limit_help')}
				validate={validators.integer(0, 10_000_000)}
			/>
			<DynamicList
				label={t('nlbw.networks')}
				uci="{S}.local_network"
				description={t('nlbw.networks_help')}
				validate={(v) => (/^[A-Za-z0-9_]+$/.test(v) ? null : validators.ipOrCidr(v))}
				testid="nlbw-networks"
			/>
			<Toggle
				label={t('nlbw.compress')}
				uci="{S}.database_compress"
				default={true}
				description={t('nlbw.compress_help')}
			/>
		</Fields>
	</Section>
{/if}

<Modal
	bind:open={detail}
	title={t('nlbw.client_protocols', { host: client ? name(client) : '' })}
	testid="nlbw-client-detail"
>
	<DataTable
		rows={client?.protocols ?? []}
		rowKey={(p) => p.name ?? ''}
		empty={t('nlbw.no_data')}
		sortKey="rx_bytes"
		sortDir="desc"
		columns={[
			{ key: 'name', label: t('nlbw.protocol'), value: (p) => p.name ?? t('nlbw.other') },
			...counters,
		]}
	>
		{#snippet cell(p, col)}
			{#if col.key === 'name'}{p.name ?? t('nlbw.other')}
			{:else}{@render counter(p, col.key)}{/if}
		{/snippet}
	</DataTable>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (detail = false)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
