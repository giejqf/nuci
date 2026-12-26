<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Adblock Fast: DNS block lists of adblock-fast (uci adblock-fast). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Pause, RefreshCw, Search } from '@lucide/svelte';
	import {
		Alert,
		Badge,
		Button,
		DynamicList,
		Fields,
		Form,
		formatBytes,
		formatNumber,
		getNuciContext,
		Loading,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { adblockFastApi, type Action, type Note, type Status } from './api';
	import { BACKENDS, cacheDir, feedUrl, instance, interfaceName } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(adblockFastApi(host));
	const C = 'adblock-fast.config';

	let st = $state<Status | null>(null);
	let error = $state('');
	/** The settings cannot be read, for example without their file. */
	let loadError = $state('');
	let busy = $state(false);
	let domain = $state('');
	let tab = $state('lists');

	const writable = $derived(host.uci.canWrite('adblock-fast'));
	const canControl = $derived(host.hasAccess('nuci-app-adblock-fast', 'write'));
	const ready = $derived(uci.isLoaded('adblock-fast'));
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const paused = $derived(!!st?.job.running && / pause \d+$/.test(st.job.command ?? ''));
	const active = $derived(!paused && st?.state === 'statusSuccess');
	const switchedOff = $derived(ready && uci.getBase('adblock-fast', 'config', 'enabled') !== '1');
	const resolver = $derived(
		String((ready && uci.get('adblock-fast', 'config', 'dns')) || BACKENDS[0]).split('.')[0],
	);

	/** The host of a list; its address is long and shown in the dialog. */
	const sourceOf = (url: string) => /^https?:\/\/([^/]+)/.exec(url)?.[1] ?? (url || '—');
	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const orElse = (key: string, fallback: string, values?: Record<string, string>) => {
		const text = t(key, values);
		return text === key ? fallback : text;
	};
	const stateText = $derived(
		paused
			? t('adblock-fast.paused')
			: st?.state
				? orElse(`adblock-fast.${st.state}`, st.state)
				: t('adblock-fast.unknown'),
	);
	/** adblock-fast reports codes; those without a text here are shown as they are. */
	const note = (n: Note) =>
		orElse(`adblock-fast.note.${n.code}`, [n.code, n.info].filter(Boolean).join(': '), {
			info: n.info,
		});

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('adblock-fast').catch((e: unknown) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function act(fn: () => Promise<unknown>) {
		busy = true;
		try {
			await fn();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction | 'pause') => void act(() => api.service(action as Action));
	const check = () => void act(() => api.check(domain.trim()));
</script>

{#if !writable && !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('adblock-fast.help')}>
	{#if st && ready}
		<ServiceControls
			testid="abf"
			running={active}
			enabled={st.enabled}
			{canControl}
			busy={working}
			blocked={switchedOff}
			rc={st.job.rc}
			onaction={run}
		>
			<Button
				icon={RefreshCw}
				disabled={working || switchedOff}
				onclick={() => run('reload')}
				testid="abf-reload">{t('adblock-fast.reload')}</Button
			>
			<Button
				icon={Pause}
				disabled={working || !active}
				onclick={() => run('pause')}
				testid="abf-pause">{t('adblock-fast.pause')}</Button
			>
		</ServiceControls>
		<Toggle
			label={t('adblock-fast.enabled')}
			description={t('adblock-fast.enabled_help')}
			uci="{C}.enabled"
			testid="abf-enabled"
		/>
		{#each st.errors as item, i (i)}<Alert kind="error" testid="abf-error">{note(item)}</Alert
			>{/each}
		{#each st.warnings as item, i (i)}
			<Alert kind={item.code === 'warningMissingRecommendedPackages' ? 'info' : 'warning'}
				>{note(item)}</Alert
			>
		{/each}
		<dl class="max-w-xl">
			<Stat label={t('adblock-fast.state')} value={stateText} testid="abf-state" />
			<Stat
				label={t('adblock-fast.entries')}
				value={formatNumber(st.entries)}
				testid="abf-entries"
			/>
			<Stat label={t('adblock-fast.backend')} value={st.backend} />
			<Stat label={t('adblock-fast.version')} value={st.version} />
		</dl>
	{:else if !error && !loadError}
		<Loading />
	{/if}
</Section>

<Tabs
	tabs={[
		{ id: 'lists', label: t('adblock-fast.feeds') },
		{ id: 'domains', label: t('adblock-fast.domains') },
		{ id: 'dns', label: t('adblock-fast.settings') },
		{ id: 'advanced', label: t('adblock-fast.advanced') },
		{ id: 'check', label: t('adblock-fast.check') },
	]}
	bind:active={tab}
>
	{#snippet children(current)}
		{#if !ready}
			{#if !loadError}<Loading />{/if}
		{:else if current === 'lists'}
			<Section title={t('adblock-fast.feeds')} description={t('adblock-fast.feeds_help')}>
				<SectionList
					config="adblock-fast"
					type="file_url"
					testid="abf-feeds"
					addLabel={t('adblock-fast.add_feed')}
					editTitle={t('adblock-fast.feed')}
					empty={t('adblock-fast.no_feeds')}
					defaults={{ enabled: '1', action: 'block' }}
					columns={[
						{ option: 'enabled', label: t('adblock-fast.state') },
						{ option: 'name', label: t('adblock-fast.name') },
						{
							option: 'url',
							label: t('adblock-fast.source'),
							format: (v) => sourceOf(String(v ?? '')),
						},
						{
							option: 'size',
							label: t('adblock-fast.size'),
							format: (v) => (Number(v) > 0 ? formatBytes(Number(v)) : '—'),
						},
					]}
				>
					{#snippet cell(column, section, text)}
						{#if column.option === 'enabled'}
							{@const on =
								(uci.get('adblock-fast', section, 'enabled') ?? '1') === '1'}
							{@const allow = uci.get('adblock-fast', section, 'action') === 'allow'}
							<Badge kind={on ? (allow ? 'info' : 'success') : 'neutral'}
								>{t(
									on
										? allow
											? 'adblock-fast.allows'
											: 'adblock-fast.blocks'
										: 'adblock-fast.off',
								)}</Badge
							>
						{:else}{text}{/if}
					{/snippet}
					{#snippet editor(s)}
						<Toggle
							label={t('adblock-fast.use')}
							uci="adblock-fast.{s}.enabled"
							default
							testid="abf-feed-enabled"
						/>
						<Fields>
							<TextField
								label={t('adblock-fast.name')}
								uci="adblock-fast.{s}.name"
								testid="abf-feed-name"
							/>
							<Select
								label={t('adblock-fast.action')}
								uci="adblock-fast.{s}.action"
								options={[
									{ value: 'block', label: t('adblock-fast.action_block') },
									{ value: 'allow', label: t('adblock-fast.action_allow') },
								]}
							/>
						</Fields>
						<TextField
							label={t('adblock-fast.url')}
							uci="adblock-fast.{s}.url"
							placeholder="https://lists.example.com/domains.txt"
							validate={validators.all(validators.required, feedUrl)}
							testid="abf-feed-url"
						/>
					{/snippet}
				</SectionList>
			</Section>
		{:else if current === 'domains'}
			<Section title={t('adblock-fast.domains')} description={t('adblock-fast.domains_help')}>
				<Fields>
					<DynamicList
						label={t('adblock-fast.allow')}
						uci="{C}.allowed_domain"
						validate={validators.hostname}
						testid="abf-allow"
					/>
					<DynamicList
						label={t('adblock-fast.block')}
						uci="{C}.blocked_domain"
						validate={validators.hostname}
						testid="abf-block"
					/>
				</Fields>
			</Section>
			<Section title={t('adblock-fast.canary')} description={t('adblock-fast.canary_help')}>
				<Fields>
					<Toggle label={t('adblock-fast.mozilla')} uci="{C}.canary_domains_mozilla" />
					<Toggle label={t('adblock-fast.icloud')} uci="{C}.canary_domains_icloud" />
				</Fields>
			</Section>
		{:else if current === 'dns'}
			<Section title={t('adblock-fast.settings')}>
				<Fields>
					<Select
						label={t('adblock-fast.backend')}
						description={t('adblock-fast.backend_help')}
						uci="{C}.dns"
						default={BACKENDS[0]}
						options={BACKENDS.map((value) => ({
							value,
							label: t(`adblock-fast.backend_${value.replace('.', '_')}`),
						}))}
						testid="abf-backend"
					/>
					{#if resolver !== 'unbound'}
						<DynamicList
							label={t(`adblock-fast.${resolver}_instance`)}
							uci="{C}.{resolver}_instance"
							description={t('adblock-fast.instances_help')}
							validate={instance}
							testid="abf-instances"
						/>
					{/if}
				</Fields>
			</Section>
			<Section title={t('adblock-fast.force_dns')} description={t('adblock-fast.force_help')}>
				<Toggle
					label={t('adblock-fast.force_on')}
					uci="{C}.force_dns"
					default
					testid="abf-force-dns"
				/>
				{#if (uci.get('adblock-fast', 'config', 'force_dns') ?? '1') === '1'}
					<Fields>
						<DynamicList
							label={t('adblock-fast.force_interfaces')}
							description={t('adblock-fast.force_interfaces_help')}
							uci="{C}.force_dns_interface"
							placeholder="lan"
							validate={interfaceName}
						/>
						<DynamicList
							label={t('adblock-fast.force_ports')}
							description={t('adblock-fast.force_ports_help')}
							uci="{C}.force_dns_port"
							validate={validators.port}
						/>
					</Fields>
				{/if}
			</Section>
		{:else if current === 'advanced'}
			<Section title={t('adblock-fast.downloads')}>
				<Fields columns={3}>
					<TextField
						label={t('adblock-fast.connect_timeout')}
						uci="{C}.download_connect_timeout"
						placeholder="10"
						validate={validators.integer(1, 60)}
					/>
					<TextField
						label={t('adblock-fast.download_timeout')}
						uci="{C}.download_timeout"
						placeholder="20"
						validate={validators.integer(1, 60)}
						testid="abf-timeout"
					/>
					<TextField
						label={t('adblock-fast.parallel')}
						uci="{C}.parallel_downloads"
						placeholder="8"
						validate={validators.integer(1, 32)}
					/>
				</Fields>
				<Fields>
					<Toggle
						label={t('adblock-fast.insecure')}
						description={t('adblock-fast.insecure_help')}
						uci="{C}.download_allow_insecure"
						default
					/>
					<Toggle
						label={t('adblock-fast.update')}
						description={t('adblock-fast.update_help')}
						uci="{C}.config_update_enabled"
					/>
				</Fields>
			</Section>
			<Section title={t('adblock-fast.cache_title')}>
				<Toggle
					label={t('adblock-fast.cache')}
					description={t('adblock-fast.cache_help')}
					uci="{C}.compressed_cache"
				/>
				{#if uci.get('adblock-fast', 'config', 'compressed_cache') === '1'}
					<Fields>
						<TextField
							label={t('adblock-fast.cache_dir')}
							description={t('adblock-fast.cache_dir_help')}
							uci="{C}.compressed_cache_dir"
							placeholder="/etc"
							validate={cacheDir}
							testid="abf-cache-dir"
						/>
					</Fields>
				{/if}
			</Section>
			<Section title={t('adblock-fast.checks')}>
				<Fields>
					<TextField
						label={t('adblock-fast.heartbeat')}
						description={t('adblock-fast.heartbeat_help')}
						uci="{C}.heartbeat_domain"
						validate={validators.hostname}
						testid="abf-heartbeat"
					/>
					{#if resolver === 'dnsmasq'}
						<Toggle
							label={t('adblock-fast.sanity')}
							description={t('adblock-fast.sanity_help')}
							uci="{C}.dnsmasq_sanity_check"
							default
						/>
					{/if}
				</Fields>
			</Section>
		{:else}
			<Section title={t('adblock-fast.check')} description={t('adblock-fast.check_help')}>
				{#if canControl}
					<Form onsubmit={check} class="flex flex-col gap-3">
						<Fields>
							<TextField
								label={t('adblock-fast.domain')}
								bind:value={domain}
								placeholder="ads.example.com"
								validate={validators.all(validators.required, validators.hostname)}
								testid="abf-check-domain"
							/>
						</Fields>
						<div>
							<Button
								type="submit"
								icon={Search}
								busy={st?.check.running}
								disabled={busy}
								testid="abf-check">{t('adblock-fast.check_go')}</Button
							>
						</div>
					</Form>
				{/if}
				{#if st?.check.command}
					<Output
						text={st.check.log ?? ''}
						label={t('adblock-fast.check')}
						empty={t(
							st.check.running
								? 'adblock-fast.check_running'
								: 'adblock-fast.check_empty',
						)}
						testid="abf-check-output"
					/>
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>
