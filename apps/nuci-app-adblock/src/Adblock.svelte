<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Adblock: DNS blocklists with adblock. Settings and feeds are
	uci (staged in the host, adblock reloads after the apply); the local
	allow- and blocklists are files saved directly, followed by a reload.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Pause, Play, RefreshCw, Search } from '@lucide/svelte';
	import {
		Alert,
		Badge,
		Button,
		DynamicList,
		Fields,
		Form,
		formatNumber,
		getNuciContext,
		ListField,
		Loading,
		Output,
		poll,
		Section,
		Select,
		Stat,
		Tabs,
		TextArea,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { adblockApi, validDomain, type AdblockStatus, type Feed, type ListName } from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(adblockApi(host));
	const G = 'adblock.global';

	let st = $state<AdblockStatus | null>(null);
	let feeds = $state<Feed[]>([]);
	let customFeeds = $state(false);
	let text = $state<Record<ListName, string>>({ allow: '', block: '' });
	let saved = $state<Record<ListName, string>>({ allow: '', block: '' });
	let saving = $state<ListName | null>(null);
	let lookup = $state('');
	let busy = $state(false);
	let error = $state('');
	let tab = $state('feeds');

	const canWrite = $derived(host.hasAccess('nuci-app-adblock', 'write'));
	const ready = $derived(uci.isLoaded('adblock') && uci.isLoaded('network'));
	const running = $derived(st?.job.running || st?.state === 'processing');
	const chosen = $derived(ready ? toList(uci.get('adblock', 'global', 'adb_feed')) : []);
	/** The catalogue plus feeds that are still configured but no longer in it. */
	const feedOptions = $derived([
		...feeds.map((f) => ({
			value: f.name,
			label: t('adblock.feed_label', { name: f.name, descr: f.descr, size: f.size }),
		})),
		...chosen
			.filter((name) => !feeds.some((f) => f.name === name))
			.map((name) => ({ value: name, label: t('adblock.feed_gone', { name }) })),
	]);
	const categoryFeeds = $derived(
		feeds.filter((f) => f.option && f.categories && chosen.includes(f.name)),
	);
	/** Devices of the configured interfaces, e.g. "br-lan (lan)". */
	const devices = $derived.by(() => {
		const names: Record<string, string[]> = {};
		for (const s of ready ? uci.sections('network', 'interface') : []) {
			const device = String(s.device ?? '');
			if (device && device !== 'lo') (names[device] ??= []).push(s['.name']);
		}
		return Object.entries(names).map(([device, ifaces]) => ({
			value: device,
			label: `${device} (${ifaces.join(', ')})`,
		}));
	});
	const force = $derived(ready && uci.get('adblock', 'global', 'adb_nftforce') === '1');

	function toList(v: unknown): string[] {
		return Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? v.split(/\s+/) : [];
	}
	const parse = (s: string) =>
		s
			.split('\n')
			.map((l) => l.trim().toLowerCase())
			.filter((l) => l && !l.startsWith('#'));
	const dirty = (l: ListName) => parse(text[l]).join('\n') !== parse(saved[l]).join('\n');
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	/** The first few lines that are not domains, or null. */
	function domains(value: string): string | null {
		const wrong = parse(value).filter((d) => !validDomain(d));
		return wrong.length
			? t('adblock.invalid_domains', { domains: wrong.slice(0, 5).join(', ') })
			: null;
	}
	const atLeastOne = (key: string) => (values: string[]) => (values.length ? null : key);

	const stateKind = (s: string | null) =>
		s === 'enabled'
			? 'success'
			: s === 'error'
				? 'error'
				: s === 'processing' || s === 'paused'
					? 'warning'
					: 'neutral';

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	async function loadLists() {
		const l = await api.lists();
		saved = { allow: l.allow.join('\n'), block: l.block.join('\n') };
		text = { ...saved };
	}

	async function act(fn: () => Promise<unknown>) {
		busy = true;
		try {
			await fn();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
		await refresh();
	}

	const runAction = (action: 'reload' | 'suspend' | 'resume') =>
		act(async () => {
			await api.run(action);
			toasts.success(t(`adblock.started_${action}`));
		});

	const saveList = (l: ListName) =>
		act(async () => {
			saving = l;
			try {
				const items = parse(text[l]);
				const r = await api.setList(l, items);
				// Only this list: the other one may hold edits that are not saved.
				saved[l] = text[l] = items.join('\n');
				toasts.success(r.job ? t('adblock.list_saved') : t('adblock.list_saved_busy'));
			} finally {
				saving = null;
			}
		});

	const search = () => void act(() => api.search(lookup.trim().toLowerCase()));

	/** Without a device and a port adblock adds no rules at all. */
	function forceChanged(on: boolean) {
		if (!on) return;
		if (!toList(uci.get('adblock', 'global', 'adb_nftdevforce')).length) {
			const lan = String(uci.get('network', 'lan', 'device') ?? '');
			if (lan) uci.set('adblock', 'global', 'adb_nftdevforce', [lan]);
		}
		if (!toList(uci.get('adblock', 'global', 'adb_nftportforce')).length)
			uci.set('adblock', 'global', 'adb_nftportforce', ['53', '853']);
	}

	onMount(() => {
		const fail = (e: unknown) => toasts.error(message(e));
		host.uci.load('adblock', 'network').catch(fail);
		api.feeds()
			.then((f) => {
				feeds = f.feeds;
				customFeeds = f.custom;
			})
			.catch(fail);
		loadLists().catch(fail);
		return poll(refresh, 3000);
	});
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if !canWrite}<Alert>{t('ui.readonly')}</Alert>{/if}

<Section title={t('adblock.status')} description={t('adblock.help')} testid="adblock-status">
	{#snippet actions()}
		{#if st}
			<Badge kind={stateKind(st.state)} testid="adblock-state"
				>{t(`adblock.state.${st.state ?? 'none'}`)}</Badge
			>
		{/if}
	{/snippet}
	{#if ready}
		<Toggle
			label={t('adblock.enabled')}
			uci="{G}.adb_enabled"
			default={false}
			testid="adblock-enabled"
		/>
	{/if}
	{#if st}
		<dl class="max-w-xl">
			<Stat
				label={t('adblock.blocked')}
				value={formatNumber(st.blocked)}
				testid="adblock-blocked"
			/>
			<Stat
				label={t('adblock.active_feeds')}
				value={st.feeds.length ? st.feeds.join(', ') : null}
			/>
			<Stat
				label={t('adblock.last_run')}
				value={st.last_run &&
					t('adblock.last_run_value', {
						time: st.last_run.time,
						seconds: st.last_run.duration,
					})}
			/>
			<Stat label={t('adblock.backend')} value={st.backend} />
		</dl>
		{#if st.state === 'error'}<Alert kind="error">{t('adblock.error_help')}</Alert>{/if}
		{#if !st.job.running && st.job.rc}<Alert kind="warning">{t('adblock.busy')}</Alert>{/if}
		{#if canWrite}
			<div class="flex flex-wrap gap-2">
				<Button
					icon={RefreshCw}
					disabled={busy || running}
					onclick={() => runAction('reload')}
					testid="adblock-reload">{t('adblock.reload')}</Button
				>
				{#if st.state === 'paused'}
					<Button
						icon={Play}
						disabled={busy || running}
						onclick={() => runAction('resume')}
						testid="adblock-resume">{t('adblock.resume')}</Button
					>
				{:else}
					<Button
						icon={Pause}
						disabled={busy || running || st.state !== 'enabled'}
						onclick={() => runAction('suspend')}
						testid="adblock-suspend">{t('adblock.suspend')}</Button
					>
				{/if}
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	tabs={[
		{ id: 'feeds', label: t('adblock.feeds') },
		{ id: 'lists', label: t('adblock.lists') },
		{ id: 'settings', label: t('adblock.settings') },
		{ id: 'lookup', label: t('adblock.lookup') },
	]}
	bind:active={tab}
>
	{#snippet children(active)}
		{#if active === 'feeds' && ready}
			<Section
				title={t('adblock.feeds')}
				description={customFeeds ? t('adblock.feeds_custom') : t('adblock.feeds_help')}
			>
				{#if feeds.length}
					<ListField
						label={t('adblock.feeds_label')}
						uci="{G}.adb_feed"
						options={feedOptions}
						testid="adblock-feeds"
					/>
				{/if}
			</Section>
			{#each categoryFeeds as f (f.name)}
				<Section
					title={t('adblock.categories', { feed: f.name })}
					description={t('adblock.categories_help')}
				>
					<ListField
						label={t('adblock.categories_label')}
						uci="{G}.{f.option}"
						options={f.categories ?? []}
						validate={atLeastOne('adblock.categories_required')}
					/>
				</Section>
			{/each}
		{:else if active === 'lists'}
			{#each ['block', 'allow'] as const as l (l)}
				<Section title={t(`adblock.list_${l}`)} description={t(`adblock.list_${l}_help`)}>
					<TextArea
						label={t('adblock.domains')}
						bind:value={text[l]}
						validate={domains}
						readonly={!canWrite}
						placeholder="ads.example.com"
						testid="adblock-list-{l}"
					/>
					{#if canWrite}
						<div>
							<Button
								kind="primary"
								busy={saving === l}
								disabled={busy || !dirty(l) || !!domains(text[l])}
								onclick={() => saveList(l)}
								testid="adblock-save-{l}">{t('adblock.save_list')}</Button
							>
						</div>
					{/if}
				</Section>
			{/each}
		{:else if active === 'settings' && ready}
			<Section title={t('adblock.settings')}>
				<Fields>
					<Select
						label={t('adblock.dns')}
						uci="{G}.adb_dns"
						options={['dnsmasq', 'unbound', 'named', 'kresd', 'smartdns'].map((v) => ({
							value: v,
							label: v,
						}))}
						description={t('adblock.dns_help')}
					/>
					<DynamicList
						label={t('adblock.trigger')}
						uci="{G}.adb_trigger"
						description={t('adblock.trigger_help')}
						validate={(v) =>
							/^[A-Za-z0-9_.-]+$/.test(v) ? null : 'adblock.trigger_invalid'}
					/>
					<Toggle
						label={t('adblock.safesearch')}
						uci="{G}.adb_safesearch"
						default={false}
						description={t('adblock.safesearch_help')}
					/>
				</Fields>
			</Section>
			<Section title={t('adblock.force')} description={t('adblock.force_help')}>
				<Toggle
					label={t('adblock.force_on')}
					uci="{G}.adb_nftforce"
					default={false}
					onchange={forceChanged}
					testid="adblock-force"
				/>
				{#if force}
					<Fields>
						<ListField
							label={t('adblock.force_devices')}
							uci="{G}.adb_nftdevforce"
							options={devices}
							description={t('adblock.force_devices_help')}
							validate={atLeastOne('adblock.force_devices_required')}
							testid="adblock-force-devices"
						/>
						<ListField
							label={t('adblock.force_ports')}
							uci="{G}.adb_nftportforce"
							options={[
								{ value: '53', label: t('adblock.port_53') },
								{ value: '853', label: t('adblock.port_853') },
								{ value: '5353', label: t('adblock.port_5353') },
							]}
							description={t('adblock.force_ports_help')}
							validate={atLeastOne('adblock.force_ports_required')}
							testid="adblock-force-ports"
						/>
					</Fields>
				{/if}
			</Section>
		{:else if active === 'lookup'}
			<Section title={t('adblock.lookup')} description={t('adblock.lookup_help')}>
				{#if canWrite}
					<Form onsubmit={search} class="flex flex-col gap-3">
						<Fields>
							<TextField
								label={t('adblock.domain')}
								bind:value={lookup}
								placeholder="ads.example.com"
								validate={(v) =>
									validDomain(v.trim().toLowerCase())
										? null
										: 'adblock.domain_invalid'}
								testid="adblock-lookup"
							/>
						</Fields>
						<div>
							<Button
								type="submit"
								icon={Search}
								busy={st?.search.running}
								disabled={busy}
								testid="adblock-lookup-go">{t('adblock.lookup_go')}</Button
							>
						</div>
					</Form>
				{/if}
				{#if st?.search.command}
					<Output
						text={st.search.log ?? ''}
						label={t('adblock.lookup')}
						empty={st.search.running
							? t('adblock.lookup_running')
							: t('adblock.lookup_empty')}
						testid="adblock-lookup-result"
					/>
				{/if}
			</Section>
		{:else}
			<Loading />
		{/if}
	{/snippet}
</Tabs>
