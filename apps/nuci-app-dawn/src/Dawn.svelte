<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → DAWN: service, what the access points hear, and the settings (uci dawn). -->
<script lang="ts">
	import { Plus } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatPercent,
		getNuciContext,
		Loading,
		poll,
		Section,
		Select,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { dawnApi, type Status } from './api';
	import {
		choices,
		defaultOf,
		fields,
		groups,
		hints,
		validate,
		type Field,
		type Group,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(dawnApi(host));
	const writable = $derived(host.uci.canWrite('dawn'));

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');
	let tab = $state('reports');

	const TABS = ['reports', 'connection', 'steering', 'scores', 'times'];

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('dawn').catch((e) => (loadError = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	/** DAWN reads the first section of a type, metrics by name. */
	const sectionOf = (g: Group) =>
		uci.sections('dawn', g.type).find((s) => g.type !== 'metric' || s['.name'] === g.id)?.[
			'.name'
		];
	const dbm = (v: number | null) => (v === null ? '—' : t('dawn.dbm', { value: v }));
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('dawn.help')}>
	{#if status}
		<ServiceControls
			testid="dawn"
			running={status.running}
			enabled={status.boot}
			canControl={host.hasAccess('nuci-app-dawn', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.config_valid}
			reload
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.config_valid}
			<Alert kind="warning" testid="dawn-invalid">{t('dawn.invalid_config')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('dawn')}
	<Tabs bind:active={tab} tabs={TABS.map((id) => ({ id, label: t(`dawn.tab_${id}`) }))}>
		{#snippet children(id)}
			{#if id === 'reports'}
				{#if status}{@render reports(status)}{/if}
			{:else}
				{#each groups.filter((g) => g.tab === id) as g (g.id)}
					<Section title={t(`dawn.${g.title}`)} description={t(`dawn.${g.hint}`)}>
						{@render settings(g, sectionOf(g))}
					</Section>
				{/each}
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet reports(st: Status)}
	{#if st.truncated}<Alert kind="warning">{t('dawn.truncated')}</Alert>{/if}
	<Section title={t('dawn.network')}>
		{#if st.aps.length}
			<DataTable
				testid="dawn-network"
				rows={st.aps}
				rowKey={(ap) => `${ap.ssid}/${ap.bssid}`}
				columns={[
					{ key: 'ssid', label: t('dawn.ssid'), sortable: true },
					{ key: 'hostname', label: t('dawn.hostname'), sortable: true },
					{ key: 'bssid', label: t('dawn.bssid'), mono: true },
					{ key: 'channel', label: t('dawn.channel'), sortable: true, align: 'right' },
					{ key: 'utilization', label: t('dawn.util'), sortable: true, align: 'right' },
					{ key: 'stations', label: t('dawn.stations'), sortable: true, align: 'right' },
				]}
			>
				{#snippet cell(ap, c)}
					{#if c.key === 'hostname'}
						{ap.hostname || '—'}{ap.iface ? ` · ${ap.iface}` : ''}
					{:else if c.key === 'bssid'}{ap.bssid}
					{:else if c.key === 'channel'}{t('dawn.channel_freq', {
							channel: ap.channel ?? '—',
							freq: ap.freq ?? '—',
						})}
					{:else if c.key === 'utilization'}{formatPercent(ap.utilization / 255)}
					{:else if c.key === 'stations'}{ap.stations}
					{:else}{ap.ssid}{/if}
				{/snippet}
			</DataTable>
		{:else}
			<Alert testid="dawn-empty">{t(st.running ? 'dawn.empty' : 'dawn.not_running')}</Alert>
		{/if}
	</Section>
	{#if st.aps.length || st.clients.length || st.probes.length}
		<Section title={t('dawn.clients')} description={t('dawn.clients_hint')}>
			<DataTable
				testid="dawn-clients"
				rows={st.clients}
				rowKey={(c) => `${c.ssid}/${c.bssid}/${c.address}`}
				filter={st.clients.length > 10}
				empty={t('dawn.no_clients')}
				columns={[
					{ key: 'address', label: t('dawn.mac'), mono: true },
					{ key: 'ssid', label: t('dawn.ssid'), sortable: true },
					{ key: 'bssid', label: t('dawn.bssid'), mono: true },
					{
						key: 'signal',
						label: t('dawn.signal'),
						sortable: true,
						align: 'right',
						value: (c) => c.signal ?? -999,
					},
					{ key: 'rrm', label: t('dawn.rrm') },
				]}
			>
				{#snippet cell(client, c)}
					{#if c.key === 'signal'}{dbm(client.signal)}
					{:else if c.key === 'ssid'}{client.ssid}
					{:else if c.key === 'address'}{client.address}
					{:else if c.key === 'bssid'}{client.bssid}
					{:else}{client.rrm.replace(/[^PAT]/g, '') || '—'}{/if}
				{/snippet}
			</DataTable>
		</Section>
		<Section title={t('dawn.hearing')} description={t('dawn.hearing_hint')}>
			<DataTable
				testid="dawn-hearing"
				rows={st.probes}
				rowKey={(p) => `${p.ssid}/${p.address}/${p.bssid}`}
				filter={st.probes.length > 10}
				empty={t('dawn.no_probes')}
				columns={[
					{ key: 'address', label: t('dawn.mac'), mono: true },
					{ key: 'ssid', label: t('dawn.ssid'), sortable: true },
					{ key: 'bssid', label: t('dawn.bssid'), mono: true },
					{ key: 'freq', label: t('dawn.freq'), sortable: true, align: 'right' },
					{
						key: 'signal',
						label: t('dawn.signal'),
						sortable: true,
						align: 'right',
						value: (p) => p.signal ?? -999,
					},
					{
						key: 'score',
						label: t('dawn.score'),
						sortable: true,
						align: 'right',
						value: (p) => p.score ?? 0,
					},
				]}
			>
				{#snippet cell(probe, c)}
					{#if c.key === 'signal'}{dbm(probe.signal)}
					{:else if c.key === 'freq'}{t('dawn.mhz', { value: probe.freq })}
					{:else if c.key === 'score'}{probe.score ?? '—'}
					{:else if c.key === 'ssid'}{probe.ssid}
					{:else if c.key === 'address'}{probe.address}
					{:else}{probe.bssid}{/if}
				{/snippet}
			</DataTable>
		</Section>
	{/if}
{/snippet}

{#snippet settings(g: Group, section: string | undefined)}
	{#if section}
		{#if g.id === 'global' && uci.get('dawn', section, 'duration') === '0'}
			<Alert kind="warning" testid="dawn-zero-duration">{t('dawn.zero_duration')}</Alert>
		{/if}
		<Fields columns={g.tab === 'scores' ? 3 : 2}>
			{#each fields.filter((f) => f.group === (g.tab === 'scores' ? 'band' : g.id)) as f (f.key)}
				{@render field(f, g, `dawn.${section}.${f.key}`)}
			{/each}
		</Fields>
	{:else}
		<Alert>
			{t(g.id === '802_11ax' ? 'dawn.missing_6ghz' : 'dawn.missing')}
			{#snippet actions()}
				{#if writable}
					<Button
						icon={Plus}
						onclick={() =>
							uci.add('dawn', g.type, g.type === 'metric' ? g.id : undefined)}
						testid="dawn-{g.id}-add">{t('dawn.add')}</Button
					>
				{/if}
			{/snippet}
		</Alert>
	{/if}
{/snippet}

{#snippet field(f: Field, g: Group, ref: string)}
	{@const label = t(`dawn.field_${f.key}`)}
	{@const testid = `dawn-${g.id}-${f.key}`}
	{@const description = hints[f.key] ? t(`dawn.${hints[f.key]}`) : undefined}
	{#if f.kind === 'bool'}
		<Toggle {label} uci={ref} {testid} />
	{:else if f.kind === 'ssid' || f.kind === 'mac'}
		<DynamicList
			{label}
			uci={ref}
			{description}
			placeholder={f.kind === 'mac' ? '02:11:22:33:44:55' : undefined}
			validate={(v) => validate(f, v)}
			{testid}
		/>
	{:else if choices[f.kind]}
		<Select
			{label}
			uci={ref}
			options={[
				{ value: '', label: t('dawn.default') },
				...choices[f.kind]!.map((v, i) => ({ value: String(i), label: t(`dawn.${v}`) })),
			]}
			{testid}
		/>
	{:else}
		<TextField
			{label}
			uci={ref}
			type={f.kind === 'secret' ? 'password' : 'text'}
			autocomplete={f.kind === 'secret' ? 'new-password' : undefined}
			{description}
			placeholder={defaultOf(g.id, f.key)}
			validate={(v) => validate(f, v)}
			{testid}
		/>
	{/if}
{/snippet}
