<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { Section, toasts } from '@nuci/ui';
	import {
		clearHistory,
		getStatus,
		runService,
		triggerPoll,
		type WifiHistoryAction,
		type WifiHistoryStatus,
	} from './api';
	import { filterStations, formatTimestamp, type StationFilter } from './wifihistory';

	let { host }: { host: HostContext } = $props();
	const canControl = $derived(host.hasAccess('nuci-app-wifihistory', 'write'));

	let status = $state<WifiHistoryStatus | null>(null);
	let filterState = $state<StationFilter>('all');
	let search = $state('');
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const visibleStations = $derived(filterStations(status?.history ?? [], filterState, search));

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
			const st = await getStatus(host);
			status = st;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	async function refreshStatus(): Promise<void> {
		try {
			const st = await getStatus(host);
			status = st;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function triggerService(action: WifiHistoryAction): Promise<void> {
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
			error = t('app.wifihistory.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	async function handlePoll(): Promise<void> {
		if (!canControl) return;
		busy = true;
		try {
			await triggerPoll(host);
			await refreshStatus();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	async function handleClear(): Promise<void> {
		if (!canControl) return;
		busy = true;
		try {
			await clearHistory(host);
			await refreshStatus();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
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
			<h1 class="text-2xl font-semibold">{t('app.wifihistory.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.wifihistory.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="wifihistory-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.wifihistory.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status}
		<Section title={t('app.wifihistory.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="wifihistory-state"
					>
						{status.running
							? t('app.wifihistory.running')
							: t('app.wifihistory.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.wifihistory.boot_enabled')
							: t('app.wifihistory.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.wifihistory.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.wifihistory.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="wifihistory-stop"
							disabled={!canControl || busy || status.job.running}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.wifihistory.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="wifihistory-restart"
							disabled={!canControl || busy || status.job.running}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.wifihistory.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="wifihistory-start"
							disabled={!canControl || busy || status.job.running}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.wifihistory.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-outline"
						data-testid="wifihistory-poll"
						disabled={!canControl || busy}
						onclick={() => void handlePoll()}
					>
						{t('app.wifihistory.poll_now')}
					</button>
					<button
						type="button"
						class="btn btn-sm btn-ghost text-error gap-1"
						data-testid="wifihistory-clear"
						disabled={!canControl || busy}
						onclick={() => void handleClear()}
					>
						<Trash2 class="h-3.5 w-3.5" />
						{t('app.wifihistory.clear')}
					</button>
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="wifihistory-boot"
						disabled={!canControl || busy || status.job.running}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.wifihistory.disable_boot')
							: t('app.wifihistory.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Section title={t('app.wifihistory.stations')}>
		<div class="mb-4 flex flex-wrap items-center gap-3">
			<div class="join">
				<button
					type="button"
					class="btn btn-xs join-item {filterState === 'all'
						? 'btn-primary'
						: 'btn-outline'}"
					onclick={() => (filterState = 'all')}
				>
					{t('app.wifihistory.filter_all')}
				</button>
				<button
					type="button"
					class="btn btn-xs join-item {filterState === 'connected'
						? 'btn-primary'
						: 'btn-outline'}"
					onclick={() => (filterState = 'connected')}
				>
					{t('app.wifihistory.filter_connected')}
				</button>
				<button
					type="button"
					class="btn btn-xs join-item {filterState === 'disconnected'
						? 'btn-primary'
						: 'btn-outline'}"
					onclick={() => (filterState = 'disconnected')}
				>
					{t('app.wifihistory.filter_disconnected')}
				</button>
			</div>
			<input
				type="text"
				class="input input-bordered input-xs w-64"
				aria-label={t('app.wifihistory.search')}
				placeholder={t('app.wifihistory.search')}
				bind:value={search}
			/>
		</div>

		{#if visibleStations.length === 0}
			<p class="text-sm text-base-content/70" data-testid="wifihistory-empty">
				{t('app.wifihistory.no_stations')}
			</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="table table-sm" data-testid="wifihistory-table">
					<thead>
						<tr>
							<th>{t('app.wifihistory.col_status')}</th>
							<th>{t('app.wifihistory.col_mac')}</th>
							<th>{t('app.wifihistory.col_host')}</th>
							<th>{t('app.wifihistory.col_network')}</th>
							<th>{t('app.wifihistory.col_signal')}</th>
							<th>{t('app.wifihistory.col_first')}</th>
							<th>{t('app.wifihistory.col_last')}</th>
						</tr>
					</thead>
					<tbody>
						{#each visibleStations as sta (sta.mac)}
							<tr>
								<td>
									<span
										class="badge badge-xs {sta.connected
											? 'badge-success'
											: 'badge-neutral'}"
									>
										{sta.connected
											? t('app.wifihistory.connected')
											: t('app.wifihistory.disconnected')}
									</span>
								</td>
								<td class="font-mono text-xs">{sta.mac}</td>
								<td class="text-xs">
									<div>{sta.hostname || '-'}</div>
									{#if sta.ipv4}
										<div class="font-mono text-base-content/70">{sta.ipv4}</div>
									{/if}
								</td>
								<td class="text-xs">
									<div>{sta.network || '-'}</div>
									{#if sta.ifname}
										<div class="font-mono text-base-content/70">
											{sta.ifname}
										</div>
									{/if}
								</td>
								<td class="font-mono text-xs">{sta.signal} / {sta.noise} dBm</td>
								<td class="text-xs">{formatTimestamp(sta.first_seen)}</td>
								<td class="text-xs">{formatTimestamp(sta.last_seen)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</Section>
</div>
