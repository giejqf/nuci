<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { ExternalLink, Play, RefreshCw, RotateCw, Square } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import {
		getLog,
		getStatus,
		runService,
		type V2rayaAction,
		type V2rayaLog,
		type V2rayaStatus,
	} from './api';
	import { flagOpt, strOpt, webUiUrl } from './v2raya';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('v2raya'));
	const canControl = $derived(host.hasAccess('nuci-app-v2raya', 'write'));

	let activeTab = $state('settings');
	let status = $state<V2rayaStatus | null>(null);
	let logData = $state<V2rayaLog | null>(null);
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const cfgSec = $derived(uci.sections('v2raya', 'v2raya')[0] ?? null);
	const secId = $derived(cfgSec?.['.name'] ?? 'config');

	const tabs = $derived([
		{ id: 'settings', label: t('app.v2raya.tab_settings') },
		{ id: 'log', label: t('app.v2raya.tab_log') },
	]);

	function stopPoll(): void {
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	}

	async function loadAll(): Promise<void> {
		loading = true;
		error = null;
		try {
			const [st, , lg] = await Promise.all([
				getStatus(host),
				uci.load('v2raya'),
				getLog(host),
			]);
			status = st;
			logData = lg;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	async function refreshStatus(): Promise<void> {
		try {
			const [st, lg] = await Promise.all([getStatus(host), getLog(host)]);
			status = st;
			logData = lg;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function triggerService(action: V2rayaAction): Promise<void> {
		if (!canControl) return;
		busy = true;
		error = null;
		try {
			await runService(host, action);
			stopPoll();
			pollTimer = setInterval(() => {
				void refreshStatus();
			}, 1000);
			await refreshStatus();
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			error = t('app.v2raya.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(key: string, value: string): void {
		if (!canWriteUci || !cfgSec) return;
		const trimmed = value.trim();
		uci.set('v2raya', secId, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(key: string, value: boolean): void {
		if (!canWriteUci || !cfgSec) return;
		uci.set('v2raya', secId, key, value ? '1' : '0');
	}

	onMount(() => {
		void loadAll();
	});

	onDestroy(() => {
		stopPoll();
	});
</script>

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold">{t('app.v2raya.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.v2raya.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="v2raya-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.v2raya.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">{t('app.v2raya.not_installed')}</div>
	{/if}

	{#if status}
		<Section title={t('app.v2raya.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="v2raya-state"
					>
						{status.running ? t('app.v2raya.running') : t('app.v2raya.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.v2raya.boot_enabled')
							: t('app.v2raya.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.v2raya.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.v2raya.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running && cfgSec}
						<a
							class="btn btn-sm btn-ghost gap-1"
							data-testid="v2raya-webui-link"
							href={webUiUrl(
								window.location.hostname,
								strOpt(cfgSec, 'address', '0.0.0.0:2017'),
							)}
							target="_blank"
							rel="noopener noreferrer"
						>
							<ExternalLink class="h-3.5 w-3.5" />
							{t('app.v2raya.open_ui')}
						</a>
					{/if}
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="v2raya-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.v2raya.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="v2raya-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.v2raya.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="v2raya-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.v2raya.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="v2raya-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.v2raya.disable_boot')
							: t('app.v2raya.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Tabs {tabs} bind:active={activeTab}>
		{#snippet children(tab)}
			{#if tab === 'settings' && cfgSec}
				<div class="space-y-6">
					<Section title={t('app.v2raya.sec_general')}>
						<div class="flex flex-wrap gap-6 mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="v2raya-enabled"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'enabled', false)}
									onchange={(e) => setFlag('enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.v2raya.enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'log_disable_color', true)}
									onchange={(e) =>
										setFlag('log_disable_color', e.currentTarget.checked)}
								/>
								<span>{t('app.v2raya.log_disable_color')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'log_disable_timestamp', false)}
									onchange={(e) =>
										setFlag('log_disable_timestamp', e.currentTarget.checked)}
								/>
								<span>{t('app.v2raya.log_disable_timestamp')}</span>
							</label>
						</div>

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-addr">
									{t('app.v2raya.address')}
								</label>
								<input
									id="v2-addr"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="v2raya-address"
									disabled={!canWriteUci}
									placeholder="0.0.0.0:2017"
									value={strOpt(cfgSec, 'address', '0.0.0.0:2017')}
									oninput={(e) => setOpt('address', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-ipv6">
									{t('app.v2raya.ipv6_support')}
								</label>
								<select
									id="v2-ipv6"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'ipv6_support', 'auto')}
									onchange={(e) => setOpt('ipv6_support', e.currentTarget.value)}
								>
									<option value="auto">{t('app.v2raya.opt_auto')}</option>
									<option value="on">{t('app.v2raya.opt_on')}</option>
									<option value="off">{t('app.v2raya.opt_off')}</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-nft">
									{t('app.v2raya.nftables_support')}
								</label>
								<select
									id="v2-nft"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'nftables_support', 'auto')}
									onchange={(e) =>
										setOpt('nftables_support', e.currentTarget.value)}
								>
									<option value="auto">{t('app.v2raya.opt_auto')}</option>
									<option value="on">{t('app.v2raya.opt_on')}</option>
									<option value="off">{t('app.v2raya.opt_off')}</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-loglvl">
									{t('app.v2raya.log_level')}
								</label>
								<select
									id="v2-loglvl"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'log_level', 'info')}
									onchange={(e) => setOpt('log_level', e.currentTarget.value)}
								>
									<option value="trace">trace</option>
									<option value="debug">debug</option>
									<option value="info">info</option>
									<option value="warn">warn</option>
									<option value="error">error</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-days">
									{t('app.v2raya.log_max_days')}
								</label>
								<input
									id="v2-days"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="3"
									value={strOpt(cfgSec, 'log_max_days', '3')}
									oninput={(e) => setOpt('log_max_days', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>

					<Section title={t('app.v2raya.sec_advanced')}>
						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-bin">
									{t('app.v2raya.v2ray_bin')}
								</label>
								<input
									id="v2-bin"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'v2ray_bin')}
									oninput={(e) => setOpt('v2ray_bin', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-confdir">
									{t('app.v2raya.v2ray_confdir')}
								</label>
								<input
									id="v2-confdir"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'v2ray_confdir')}
									oninput={(e) => setOpt('v2ray_confdir', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-thook">
									{t('app.v2raya.transparent_hook')}
								</label>
								<input
									id="v2-thook"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'transparent_hook')}
									oninput={(e) =>
										setOpt('transparent_hook', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-chook">
									{t('app.v2raya.core_hook')}
								</label>
								<input
									id="v2-chook"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'core_hook')}
									oninput={(e) => setOpt('core_hook', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="v2-pm">
									{t('app.v2raya.plugin_manager')}
								</label>
								<input
									id="v2-pm"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'plugin_manager')}
									oninput={(e) => setOpt('plugin_manager', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>
				</div>
			{:else if tab === 'log'}
				<Section title={t('app.v2raya.log_title')}>
					{#if logData?.content}
						<pre
							class="max-h-96 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs"
							data-testid="v2raya-log-output">{logData.content}</pre>
					{:else}
						<p class="text-sm text-base-content/70">{t('app.v2raya.no_log')}</p>
					{/if}
				</Section>
			{/if}
		{/snippet}
	</Tabs>
</div>
