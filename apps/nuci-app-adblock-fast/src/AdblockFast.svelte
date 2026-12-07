<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		getNuciContext,
		poll,
		Section,
		SectionList,
		Select,
		Stat,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { adblockFastApi, type Action, type Status } from './api';
	import { feedUrl } from './validate';
	import en from './en.json';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(adblockFastApi(host));
	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let domain = $state('');
	const canRun = $derived(host.hasAccess('nuci-app-adblock-fast', 'write'));
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const stateText = $derived(
		st?.state && Object.hasOwn(en, `adblock-fast.${st.state}`)
			? t(`adblock-fast.${st.state}`)
			: t('adblock-fast.unknown'),
	);
	const BACKENDS = [
		'dnsmasq.servers',
		'dnsmasq.addnhosts',
		'dnsmasq.conf',
		'dnsmasq.ipset',
		'dnsmasq.nftset',
		'smartdns.domainset',
		'smartdns.ipset',
		'smartdns.nftset',
		'unbound.adb_list',
	];
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('adblock-fast').catch((e: unknown) => {
			loadError = String(e);
		});
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
	async function check() {
		busy = true;
		try {
			await api.check(domain);
			await refresh();
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('adblock-fast.nav')} description={t('adblock-fast.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !host.uci.canWrite('adblock-fast')}<p>{t('adblock-fast.read_only')}</p>{/if}
	{#if st}
		<dl class="grid gap-4 sm:grid-cols-3">
			<Stat label={t('adblock-fast.state')} value={stateText} testid="abf-state" />
			<Stat
				label={t('adblock-fast.entries')}
				value={st.entries ?? '—'}
				testid="abf-entries"
			/>
			<Stat label={t('adblock-fast.backend')} value={st.backend ?? '—'} />
		</dl>
		<p class="text-sm">{st.message}</p>
		{#if st.errors?.length || st.warnings?.length}
			<details>
				<summary>{t('adblock-fast.diagnostics')}</summary>
				<ul class="text-sm">
					{#each [...(st.errors ?? []), ...(st.warnings ?? [])] as item, i (i)}<li>
							{item.code}: {item.info}
						</li>{/each}
				</ul>
			</details>
		{/if}
		<p class="text-sm" data-testid="abf-boot">
			{st.enabled ? t('adblock-fast.boot_on') : t('adblock-fast.boot_off')}
		</p>
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('adblock-fast.failed', { code: st.job.rc })}
			</p>{/if}
		{#if canRun}
			<div class="flex flex-wrap gap-2">
				{#each ['start', 'stop', 'reload', 'restart', 'pause', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="abf-{action}">{t(`adblock-fast.${action}`)}</button
					>
				{/each}
			</div>
		{/if}
	{/if}
</Section>

{#if uci.isLoaded('adblock-fast')}
	<Section title={t('adblock-fast.settings')}>
		<Toggle
			label={t('adblock-fast.enabled')}
			uci="adblock-fast.config.enabled"
			testid="abf-enabled"
		/>
		<Select
			label={t('adblock-fast.backend')}
			uci="adblock-fast.config.dns"
			options={BACKENDS.map((value) => ({ value, label: value }))}
			testid="abf-backend"
		/>
		<DynamicList
			label={t('adblock-fast.dnsmasq_instance')}
			uci="adblock-fast.config.dnsmasq_instance"
			description={t('adblock-fast.instances_help')}
		/>
		<DynamicList
			label={t('adblock-fast.smartdns_instance')}
			uci="adblock-fast.config.smartdns_instance"
			description={t('adblock-fast.instances_help')}
		/>
		<Toggle
			label={t('adblock-fast.force_dns')}
			uci="adblock-fast.config.force_dns"
			default={true}
			testid="abf-force-dns"
		/>
		<DynamicList
			label={t('adblock-fast.force_ports')}
			uci="adblock-fast.config.force_dns_port"
			validate={validators.port}
		/>
		<DynamicList
			label={t('adblock-fast.force_interfaces')}
			uci="adblock-fast.config.force_dns_interface"
		/>
	</Section>
	<Section title={t('adblock-fast.domains')}>
		<DynamicList
			label={t('adblock-fast.allow')}
			uci="adblock-fast.config.allowed_domain"
			validate={validators.hostname}
			testid="abf-allow"
		/>
		<DynamicList
			label={t('adblock-fast.block')}
			uci="adblock-fast.config.blocked_domain"
			validate={validators.hostname}
			testid="abf-block"
		/>
		<Toggle
			label={t('adblock-fast.mozilla')}
			uci="adblock-fast.config.canary_domains_mozilla"
		/>
		<Toggle label={t('adblock-fast.icloud')} uci="adblock-fast.config.canary_domains_icloud" />
	</Section>
	<Section title={t('adblock-fast.feeds')}>
		<SectionList
			config="adblock-fast"
			type="file_url"
			testid="abf-feeds"
			addLabel={t('adblock-fast.add_feed')}
			editTitle={t('adblock-fast.feed')}
			defaults={{ enabled: '1', action: 'block' }}
			columns={[
				{ option: 'name', label: t('adblock-fast.name') },
				{ option: 'url', label: t('adblock-fast.url') },
				{ option: 'action', label: t('adblock-fast.action') },
				{ option: 'enabled', label: t('adblock-fast.enabled') },
			]}
		>
			{#snippet editor(s)}
				<TextField label={t('adblock-fast.name')} uci="adblock-fast.{s}.name" />
				<TextField
					label={t('adblock-fast.url')}
					uci="adblock-fast.{s}.url"
					validate={validators.all(validators.required, feedUrl)}
					testid="abf-feed-url"
				/>
				<Select
					label={t('adblock-fast.action')}
					uci="adblock-fast.{s}.action"
					options={[
						{ value: 'block', label: t('adblock-fast.block') },
						{ value: 'allow', label: t('adblock-fast.allow') },
					]}
				/>
				<Toggle
					label={t('adblock-fast.enabled')}
					uci="adblock-fast.{s}.enabled"
					default={true}
				/>
			{/snippet}
		</SectionList>
	</Section>
	<Section title={t('adblock-fast.advanced')}>
		<Toggle label={t('adblock-fast.cache')} uci="adblock-fast.config.compressed_cache" />
		<TextField
			label={t('adblock-fast.cache_dir')}
			uci="adblock-fast.config.compressed_cache_dir"
		/>
		<TextField
			label={t('adblock-fast.connect_timeout')}
			uci="adblock-fast.config.download_connect_timeout"
			validate={validators.integer(1, 60)}
		/>
		<TextField
			label={t('adblock-fast.download_timeout')}
			uci="adblock-fast.config.download_timeout"
			validate={validators.integer(1, 60)}
		/>
		<TextField
			label={t('adblock-fast.parallel')}
			uci="adblock-fast.config.parallel_downloads"
			validate={validators.integer(1, 32)}
		/>
		<Toggle
			label={t('adblock-fast.insecure')}
			uci="adblock-fast.config.download_allow_insecure"
		/>
		<Toggle label={t('adblock-fast.update')} uci="adblock-fast.config.config_update_enabled" />
		<TextField
			label={t('adblock-fast.heartbeat')}
			uci="adblock-fast.config.heartbeat_domain"
			testid="abf-heartbeat"
		/>
		<Toggle
			label={t('adblock-fast.sanity')}
			uci="adblock-fast.config.dnsmasq_sanity_check"
			default={true}
		/>
	</Section>
{/if}
{#if canRun}
	<Section title={t('adblock-fast.check')}>
		<TextField
			label={t('adblock-fast.domain')}
			bind:value={domain}
			validate={validators.hostname}
		/>
		<button
			type="button"
			class="btn btn-sm"
			disabled={working ||
				!!st?.check.running ||
				!domain ||
				validators.hostname(domain) !== null}
			onclick={check}>{t('adblock-fast.check')}</button
		>
		{#if st?.check.log}<pre
				class="overflow-auto text-sm whitespace-pre-wrap"
				data-testid="abf-check-output">{st.check.log}</pre>{/if}
	</Section>
{/if}
