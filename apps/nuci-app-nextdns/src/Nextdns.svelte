<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		getNuciContext,
		poll,
		Section,
		Tabs,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { nextdnsApi, type Action, type LogResult, type Status } from './api';
	import { cacheSizeOk, configIdOk, forwarderOk } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(nextdnsApi(host));
	const writable = $derived(host.uci.canWrite('nextdns'));
	const canRun = $derived(host.hasAccess('nuci-app-nextdns', 'write'));

	let st = $state<Status | null>(null);
	let logData = $state<LogResult | null>(null);
	let error = $state('');
	let loadError = $state('');
	let logError = $state('');
	let busy = $state(false);
	let logBusy = $state(false);
	let tab = $state('overview');

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('nextdns'));
	const mainSection = $derived(uci.sections('nextdns', 'nextdns')[0]);
	const mainId = $derived(mainSection?.['.name'] ?? 'main');

	const configValidator = (v: string) => (configIdOk(v) ? null : t('nextdns.err_config'));
	const cacheValidator = (v: string) => (cacheSizeOk(v) ? null : t('nextdns.err_cache_size'));
	const forwarderValidator = (v: string) => (forwarderOk(v) ? null : t('nextdns.err_forwarder'));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	async function refreshLog() {
		logBusy = true;
		try {
			logData = await api.log();
			logError = '';
		} catch (e) {
			logError = String((e as Error).message ?? e);
		} finally {
			logBusy = false;
		}
	}

	onMount(() => {
		void host.uci.load('nextdns').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab === 'logs' && logData === null && !logBusy) void refreshLog();
	});

	async function run(action: Action) {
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

<Section title={t('nextdns.nav')} description={t('nextdns.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('nextdns.read_only')}</p>{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="nextdns-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="nextdns-running"
				>{st.running ? t('nextdns.running') : t('nextdns.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="nextdns-boot"
				>{st.enabled ? t('nextdns.boot_on') : t('nextdns.boot_off')}</span
			>
		</div>
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="nextdns-{action}">{t(`nextdns.${action}`)}</button
					>
				{/each}
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('nextdns.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{:else if !error}
		<span class="loading loading-spinner" role="status" aria-label={t('nextdns.loading')}
		></span>
	{/if}
</Section>

{#if loaded}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'overview', label: t('nextdns.tab_overview') },
			{ id: 'logs', label: t('nextdns.tab_logs') },
		]}
	>
		{#if tab === 'overview'}
			<Section title={t('nextdns.general_title')}>
				<Toggle
					label={t('nextdns.enabled')}
					description={t('nextdns.enabled_help')}
					uci="nextdns.{mainId}.enabled"
					default={true}
					testid="nextdns-enabled"
				/>
				<TextField
					label={t('nextdns.config_id')}
					description={t('nextdns.config_id_help')}
					uci="nextdns.{mainId}.config"
					validate={configValidator}
					placeholder="abcdef"
					testid="nextdns-config"
				/>
				<Toggle
					label={t('nextdns.setup_router')}
					description={t('nextdns.setup_router_help')}
					uci="nextdns.{mainId}.setup_router"
					default={true}
					testid="nextdns-setup-router"
				/>
				<Toggle
					label={t('nextdns.report_client_info')}
					description={t('nextdns.report_client_info_help')}
					uci="nextdns.{mainId}.report_client_info"
					default={true}
					testid="nextdns-report-client"
				/>
				<Toggle
					label={t('nextdns.log_queries')}
					description={t('nextdns.log_queries_help')}
					uci="nextdns.{mainId}.log_queries"
					default={false}
					testid="nextdns-log-queries"
				/>
			</Section>
			<Section title={t('nextdns.advanced_title')}>
				<TextField
					label={t('nextdns.cache_size')}
					description={t('nextdns.cache_size_help')}
					uci="nextdns.{mainId}.cache_size"
					validate={cacheValidator}
					placeholder="10MB"
					testid="nextdns-cache-size"
				/>
				<Toggle
					label={t('nextdns.bogus_priv')}
					description={t('nextdns.bogus_priv_help')}
					uci="nextdns.{mainId}.bogus_priv"
					default={true}
				/>
				<Toggle
					label={t('nextdns.use_hosts')}
					description={t('nextdns.use_hosts_help')}
					uci="nextdns.{mainId}.use_hosts"
					default={true}
				/>
				<Toggle
					label={t('nextdns.detect_captive_portals')}
					description={t('nextdns.detect_captive_portals_help')}
					uci="nextdns.{mainId}.detect_captive_portals"
					default={false}
				/>
				<DynamicList
					label={t('nextdns.forwarder')}
					description={t('nextdns.forwarder_help')}
					uci="nextdns.{mainId}.forwarder"
					validate={forwarderValidator}
					placeholder="lan=192.168.1.1"
					testid="nextdns-forwarder"
				/>
			</Section>
		{:else if tab === 'logs'}
			<Section title={t('nextdns.tab_logs')} description={t('nextdns.logs_help')}>
				<div class="mb-3">
					<button
						type="button"
						class="btn btn-sm"
						disabled={logBusy}
						onclick={refreshLog}
						data-testid="nextdns-log-refresh">{t('nextdns.refresh_logs')}</button
					>
				</div>
				{#if logError}<p role="alert" class="text-error text-sm">{logError}</p>{/if}
				{#if logData}
					{#if logData.truncated}
						<p class="text-base-content/75 mb-2 text-xs">
							{t('nextdns.logs_truncated')}
						</p>
					{/if}
					{#if logData.lines.length === 0}
						<p class="text-base-content/75 text-sm" data-testid="nextdns-log-empty">
							{t('nextdns.logs_empty')}
						</p>
					{:else}
						<pre
							class="bg-base-200 max-h-96 overflow-auto rounded p-3 font-mono text-xs"
							data-testid="nextdns-log-output">{logData.lines.join('\n')}</pre>
					{/if}
				{:else if !logError}
					<span
						class="loading loading-spinner"
						role="status"
						aria-label={t('nextdns.loading')}
					></span>
				{/if}
			</Section>
		{/if}
	</Tabs>
{/if}
