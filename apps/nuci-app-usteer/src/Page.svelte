<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Usteer: access points and clients usteer knows, steering settings (uci usteer). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { getLocale, t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		DataTable,
		DynamicList,
		Fields,
		Form,
		formatPercent,
		getNuciContext,
		ListField,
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
	import { usteerApi, type UsteerStatus } from './api';
	import {
		apRows,
		channelOf,
		clientRows,
		EVENT_LOG_TYPES,
		inRange,
		macLevel,
		networkName,
		NUMBERS,
		scriptPath,
		ssid,
		type NumberOption,
	} from './usteer';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(usteerApi(host));

	let status = $state<UsteerStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');
	let tab = $state('status');

	const loaded = $derived(uci.isLoaded('usteer'));
	// The init script reads network and enabled from the last section.
	const id = $derived(uci.sections('usteer', 'usteer').at(-1)?.['.name']);
	const at = $derived(`usteer.${id}`);
	const off = $derived(!!id && asString(uci.getBase('usteer', id, 'enabled')) === '0');

	const aps = $derived(status ? apRows(status.local_info, status.remote_info) : []);
	const clients = $derived(status ? clientRows(status.clients, aps) : []);
	const peers = $derived(
		Object.entries(status?.remote_hosts ?? {}).map(([address, peer]) => ({
			address,
			id: peer.id,
		})),
	);

	const hostName = (address: string | null) => address ?? t('app.usteer.this_router');
	function channel(freq: number | null): string {
		const c = channelOf(freq);
		if (!c) return freq === null ? '—' : `${freq} MHz`;
		return t('app.usteer.channel_band', {
			channel: c.channel,
			band: Number(c.band).toLocaleString(getLocale()),
		});
	}
	const dbm = (v: number | null) => (v === null ? '—' : `${v} dBm`);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci
			.load('usteer')
			.catch((e: unknown) => (loadError = String((e as Error).message ?? e)));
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
</script>

{#if !host.uci.canWrite('usteer')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if loadError || error}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.usteer.subtitle')}>
	{#if status}
		<ServiceControls
			testid="usteer"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-usteer', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={off}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each status?.instances ?? [] as inst (inst.name)}
					{#if inst.pid}<Badge mono>{t('app.usteer.pid', { pid: inst.pid })}</Badge>{/if}
				{/each}
			{/snippet}
		</ServiceControls>
		{#if off}
			<Alert kind="warning" testid="usteer-off">{t('app.usteer.switched_off')}</Alert>
		{:else if status.running && !status.ubus_available}
			<Alert kind="warning" testid="usteer-silent">{t('app.usteer.no_answer')}</Alert>
		{/if}
		{#if status.truncated}<Alert>{t('app.usteer.truncated')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'status', label: t('app.usteer.tab_status') },
		{ id: 'clients', label: t('app.usteer.tab_clients') },
		{ id: 'general', label: t('app.usteer.tab_general') },
		{ id: 'roaming', label: t('app.usteer.tab_roaming') },
		{ id: 'bands', label: t('app.usteer.tab_bands') },
	]}
>
	{#if tab === 'status'}
		<Section title={t('app.usteer.aps')} description={t('app.usteer.aps_help')}>
			<DataTable
				testid="usteer-aps"
				rows={aps}
				rowKey={(r) => r.key}
				empty={t('app.usteer.no_aps')}
				columns={[
					{ key: 'host', label: t('app.usteer.ap'), value: (r) => hostName(r.host) },
					{ key: 'ssid', label: t('app.usteer.ssid') },
					{
						key: 'bssid',
						label: t('app.usteer.bssid'),
						mono: true,
						class: 'whitespace-nowrap',
					},
					{ key: 'freq', label: t('app.usteer.channel'), class: 'whitespace-nowrap' },
					{ key: 'clients', label: t('app.usteer.clients'), align: 'right' },
					{ key: 'load', label: t('app.usteer.load'), align: 'right' },
					{ key: 'noise', label: t('app.usteer.noise'), align: 'right' },
					{ key: 'roamed', label: t('app.usteer.roamed'), align: 'right' },
				]}
			>
				{#snippet cell(r, c)}
					{#if c.key === 'host'}
						<span class="block">
							{hostName(r.host)}
							<span class="text-base-content/70 block font-mono text-xs"
								>{r.iface}</span
							>
						</span>
					{:else if c.key === 'ssid'}{r.ssid || '—'}
					{:else if c.key === 'bssid'}
						{r.bssid || '—'}
					{:else if c.key === 'freq'}{channel(r.freq)}
					{:else if c.key === 'clients'}{r.clients ?? '—'}
					{:else if c.key === 'load'}{r.load === null ? '—' : formatPercent(r.load / 100)}
					{:else if c.key === 'noise'}{dbm(r.noise)}
					{:else}{r.roamedOut} / {r.roamedIn}{/if}
				{/snippet}
			</DataTable>
		</Section>
		<Section title={t('app.usteer.peers')} description={t('app.usteer.peers_help')}>
			<DataTable
				testid="usteer-peers"
				rows={peers}
				rowKey={(r) => r.address}
				empty={t('app.usteer.no_peers')}
				columns={[
					{ key: 'address', label: t('app.usteer.address'), mono: true },
					{ key: 'id', label: t('app.usteer.node_id'), mono: true },
				]}
			>
				{#snippet cell(r, c)}
					{c.key === 'address' ? r.address : (r.id ?? '—')}
				{/snippet}
			</DataTable>
		</Section>
	{:else if tab === 'clients'}
		<Section title={t('app.usteer.tab_clients')} description={t('app.usteer.clients_help')}>
			<DataTable
				testid="usteer-clients"
				rows={clients}
				rowKey={(r) => r.key}
				filter
				empty={t('app.usteer.no_clients')}
				columns={[
					{
						key: 'mac',
						label: t('app.usteer.client'),
						sortable: true,
						mono: true,
						class: 'whitespace-nowrap',
					},
					{ key: 'host', label: t('app.usteer.ap'), value: (r) => hostName(r.host) },
					{ key: 'ssid', label: t('app.usteer.ssid') },
					{ key: 'freq', label: t('app.usteer.channel'), class: 'whitespace-nowrap' },
					{
						key: 'signal',
						label: t('app.usteer.signal'),
						align: 'right',
						sortable: true,
						value: (r) => r.signal ?? -999,
					},
					{
						key: 'connected',
						label: t('app.usteer.state'),
						value: (r) => t(r.connected ? 'app.usteer.connected' : 'app.usteer.heard'),
					},
				]}
			>
				{#snippet cell(r, c)}
					{#if c.key === 'mac'}
						{r.mac}
					{:else if c.key === 'host'}
						<span class="block">
							{hostName(r.host)}
							<span class="text-base-content/70 block font-mono text-xs"
								>{r.iface}</span
							>
						</span>
					{:else if c.key === 'ssid'}{r.ssid || '—'}
					{:else if c.key === 'freq'}{channel(r.freq)}
					{:else if c.key === 'signal'}{dbm(r.signal)}
					{:else}
						<Badge kind={r.connected ? 'success' : 'neutral'}
							>{t(r.connected ? 'app.usteer.connected' : 'app.usteer.heard')}</Badge
						>
					{/if}
				{/snippet}
			</DataTable>
		</Section>
	{:else if loaded && !id}
		<Alert kind="warning">{t('app.usteer.no_config')}</Alert>
	{:else if loaded}
		<Form class="flex flex-col gap-5">
			{#if tab === 'general'}
				<Section title={t('app.usteer.sec_general')}>
					<Fields>
						<Toggle
							label={t('app.usteer.enabled')}
							description={t('app.usteer.enabled_help')}
							uci="{at}.enabled"
							default={true}
							testid="usteer-enabled"
						/>
						<Toggle
							label={t('app.usteer.assoc_steering')}
							description={t('app.usteer.assoc_steering_help')}
							uci="{at}.assoc_steering"
						/>
						<DynamicList
							label={t('app.usteer.ssid_list')}
							description={t('app.usteer.ssid_list_help')}
							uci="{at}.ssid_list"
							validate={ssid}
							testid="usteer-ssids"
						/>
						<TextField
							label={t('app.usteer.node_up_script')}
							description={t('app.usteer.node_up_script_help')}
							uci="{at}.node_up_script"
							placeholder="/etc/usteer-node-up"
							validate={scriptPath}
						/>
					</Fields>
				</Section>
				<Section title={t('app.usteer.peers')}>
					<Fields>
						<Toggle
							label={t('app.usteer.local_mode')}
							description={t('app.usteer.local_mode_help')}
							uci="{at}.local_mode"
							testid="usteer-local-mode"
						/>
						<Toggle label={t('app.usteer.ipv6')} uci="{at}.ipv6" />
						{@render numbers(NUMBERS.peers)}
						<DynamicList
							label={t('app.usteer.network')}
							description={t('app.usteer.network_help')}
							uci="{at}.network"
							placeholder="lan"
							validate={networkName}
							testid="usteer-network"
						/>
					</Fields>
				</Section>
				<Section title={t('app.usteer.sec_records')}>
					<Fields columns={3}>{@render numbers(NUMBERS.records)}</Fields>
				</Section>
				<Section title={t('app.usteer.sec_log')}>
					<Fields>
						<Toggle label={t('app.usteer.syslog')} uci="{at}.syslog" default={true} />
						<Select
							label={t('app.usteer.debug_level')}
							uci="{at}.debug_level"
							options={[0, 1, 2, 3, 4, 5].map((n) => ({
								value: String(n),
								label: t(`app.usteer.level_${n}`),
							}))}
							testid="usteer-debug-level"
						/>
					</Fields>
					<ListField
						label={t('app.usteer.event_log_types')}
						uci="{at}.event_log_types"
						options={EVENT_LOG_TYPES.map((v) => ({
							value: v,
							label: t(`app.usteer.event_${v}`),
						}))}
						testid="usteer-events"
					/>
				</Section>
			{:else if tab === 'roaming'}
				<Section
					title={t('app.usteer.sec_access')}
					description={t('app.usteer.level_help')}
				>
					<Fields columns={3}>{@render numbers(NUMBERS.access)}</Fields>
				</Section>
				<Section
					title={t('app.usteer.sec_roaming')}
					description={t('app.usteer.level_help')}
				>
					<Fields columns={3}>{@render numbers(NUMBERS.roaming)}</Fields>
				</Section>
				<Section
					title={t('app.usteer.sec_requests')}
					description={t('app.usteer.requests_help')}
				>
					<Fields>
						<Select
							label={t('app.usteer.aggressiveness')}
							uci="{at}.aggressiveness"
							options={[0, 1, 2, 3, 4].map((n) => ({
								value: String(n),
								label: t(`app.usteer.aggressiveness_${n}`),
							}))}
							default="3"
							testid="usteer-aggressiveness"
						/>
						<DynamicList
							label={t('app.usteer.aggressiveness_mac_list')}
							description={t('app.usteer.aggressiveness_mac_list_help')}
							uci="{at}.aggressiveness_mac_list"
							placeholder="02:00:00:00:01:00,2"
							validate={macLevel}
							testid="usteer-mac-levels"
						/>
						{@render numbers(NUMBERS.requests)}
					</Fields>
				</Section>
			{:else}
				<Section title={t('app.usteer.sec_bands')}>
					<Fields columns={3}>{@render numbers(NUMBERS.bands)}</Fields>
				</Section>
				<Section title={t('app.usteer.sec_load')}>
					<Toggle
						label={t('app.usteer.load_kick_enabled')}
						description={t('app.usteer.load_kick_enabled_help')}
						uci="{at}.load_kick_enabled"
					/>
					<Fields>{@render numbers(NUMBERS.load)}</Fields>
				</Section>
			{/if}
		</Form>
	{:else if !loadError}
		<Loading />
	{/if}
</Tabs>

{#snippet numbers(options: NumberOption[])}
	{#each options as o (o.key)}
		<TextField
			label={t(`app.usteer.${o.key}`)}
			description={o.help ? t(`app.usteer.${o.key}_help`) : undefined}
			uci="{at}.{o.key}"
			placeholder={o.default}
			validate={inRange(o)}
			testid="usteer-{o.key}"
		/>
	{/each}
{/snippet}
