<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, Plus, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import {
		getGraph,
		getStatus,
		removeInterface,
		resetInterface,
		runService,
		type VnstatAction,
		type VnstatGraphMode,
		type VnstatStatus,
		type VnstatTrafficEntry,
	} from './api';
	import { formatBytes, formatPeriod, readInterfaces, validIface } from './vnstat2';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('vnstat'));
	const canControl = $derived(host.hasAccess('nuci-app-vnstat2', 'write'));

	let activeTab = $state('traffic');
	let status = $state<VnstatStatus | null>(null);
	let selectedIface = $state('');
	let selectedPeriod = $state<'day' | 'hour' | 'month' | 'year' | 'top' | 'fiveminute'>('day');
	let graphMode = $state<VnstatGraphMode>('s');
	let graphPng = $state('');
	let graphLoading = $state(false);
	let newIface = $state('');
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const cfgSec = $derived(uci.sections('vnstat', 'vnstat')[0] ?? null);
	const secId = $derived(cfgSec?.['.name'] ?? '');
	const configuredIfaces = $derived(readInterfaces(cfgSec ?? undefined));
	const statIfaces = $derived(status?.stats?.interfaces ?? []);
	const activeIfaceStats = $derived(
		statIfaces.find((i) => i.name === selectedIface) ?? statIfaces[0] ?? null,
	);
	const periodRows = $derived<VnstatTrafficEntry[]>(
		activeIfaceStats?.traffic?.[selectedPeriod] ?? [],
	);

	const tabs = $derived([
		{ id: 'traffic', label: t('app.vnstat2.tab_traffic') },
		{ id: 'graphs', label: t('app.vnstat2.tab_graphs') },
		{ id: 'settings', label: t('app.vnstat2.tab_settings') },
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
			const [st] = await Promise.all([getStatus(host), uci.load('vnstat')]);
			status = st;
			if (!selectedIface) {
				selectedIface = st.stats?.interfaces?.[0]?.name ?? st.db_interfaces[0] ?? '';
			}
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
			if (!selectedIface) {
				selectedIface = st.stats?.interfaces?.[0]?.name ?? st.db_interfaces[0] ?? '';
			}
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function triggerService(action: VnstatAction): Promise<void> {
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
			error = t('app.vnstat2.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	async function loadGraph(): Promise<void> {
		const target = selectedIface || status?.db_interfaces[0] || '';
		if (!target) return;
		graphLoading = true;
		graphPng = '';
		try {
			const res = await getGraph(host, target, graphMode);
			graphPng =
				res.available && res.png_base64 ? `data:image/png;base64,${res.png_base64}` : '';
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			graphLoading = false;
		}
	}

	function addConfiguredIface(): void {
		if (!canWriteUci) return;
		const name = newIface.trim();
		if (!validIface(name) || configuredIfaces.includes(name)) return;
		const targetSec = secId || uci.add('vnstat', 'vnstat');
		uci.set('vnstat', targetSec, 'interface', [...configuredIfaces, name]);
		newIface = '';
	}

	function removeConfiguredIface(name: string): void {
		if (!canWriteUci || !secId) return;
		const next = configuredIfaces.filter((x) => x !== name);
		uci.set('vnstat', secId, 'interface', next.length === 0 ? undefined : next);
	}

	async function handleDbReset(iface: string): Promise<void> {
		if (!canControl) return;
		busy = true;
		try {
			await resetInterface(host, iface);
			await refreshStatus();
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			error = t('app.vnstat2.error_db', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	async function handleDbRemove(iface: string): Promise<void> {
		if (!canControl) return;
		busy = true;
		try {
			await removeInterface(host, iface);
			await refreshStatus();
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			error = t('app.vnstat2.error_db', { error: msg });
			toasts.error(error);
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
			<h1 class="text-2xl font-semibold">{t('app.vnstat2.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.vnstat2.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="vnstat2-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.vnstat2.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			{t('app.vnstat2.not_installed')}
		</div>
	{/if}

	{#if status}
		<Section title={t('app.vnstat2.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="vnstat2-state"
					>
						{status.running ? t('app.vnstat2.running') : t('app.vnstat2.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.vnstat2.boot_enabled')
							: t('app.vnstat2.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.vnstat2.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.vnstat2.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="vnstat2-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.vnstat2.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="vnstat2-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.vnstat2.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="vnstat2-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.vnstat2.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="vnstat2-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.vnstat2.disable_boot')
							: t('app.vnstat2.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Tabs {tabs} bind:active={activeTab}>
		{#snippet children(tab)}
			{#if tab === 'traffic'}
				<Section title={t('app.vnstat2.tab_traffic')}>
					{#if !activeIfaceStats}
						<p class="text-sm text-base-content/70">{t('app.vnstat2.no_data')}</p>
					{:else}
						<div class="space-y-4">
							<div class="flex flex-wrap items-end gap-4">
								<div>
									<label class="mb-1 block text-sm font-medium" for="vn-iface">
										{t('app.vnstat2.interface')}
									</label>
									<select
										id="vn-iface"
										class="select select-bordered select-sm"
										data-testid="vnstat2-iface-select"
										bind:value={selectedIface}
									>
										{#each statIfaces as iface (iface.name)}
											<option value={iface.name}>{iface.name}</option>
										{/each}
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="vn-period">
										{t('app.vnstat2.period')}
									</label>
									<select
										id="vn-period"
										class="select select-bordered select-sm"
										bind:value={selectedPeriod}
									>
										<option value="fiveminute">{t('app.vnstat2.mode_5')}</option
										>
										<option value="hour">{t('app.vnstat2.mode_h')}</option>
										<option value="day">{t('app.vnstat2.mode_d')}</option>
										<option value="month">{t('app.vnstat2.mode_m')}</option>
										<option value="year">{t('app.vnstat2.mode_y')}</option>
										<option value="top">{t('app.vnstat2.mode_t')}</option>
									</select>
								</div>
							</div>

							<div class="grid gap-4 sm:grid-cols-3">
								<div class="rounded-box border border-base-300 bg-base-100 p-3">
									<div class="text-xs text-base-content/70">
										{t('app.vnstat2.total_rx')}
									</div>
									<div
										class="text-lg font-semibold font-mono"
										data-testid="vnstat2-total-rx"
									>
										{formatBytes(activeIfaceStats.traffic?.total?.rx ?? 0)}
									</div>
								</div>
								<div class="rounded-box border border-base-300 bg-base-100 p-3">
									<div class="text-xs text-base-content/70">
										{t('app.vnstat2.total_tx')}
									</div>
									<div
										class="text-lg font-semibold font-mono"
										data-testid="vnstat2-total-tx"
									>
										{formatBytes(activeIfaceStats.traffic?.total?.tx ?? 0)}
									</div>
								</div>
								<div class="rounded-box border border-base-300 bg-base-100 p-3">
									<div class="text-xs text-base-content/70">
										{t('app.vnstat2.total_all')}
									</div>
									<div class="text-lg font-semibold font-mono">
										{formatBytes(
											(activeIfaceStats.traffic?.total?.rx ?? 0) +
												(activeIfaceStats.traffic?.total?.tx ?? 0),
										)}
									</div>
								</div>
							</div>

							{#if periodRows.length === 0}
								<p class="text-sm text-base-content/70">
									{t('app.vnstat2.no_entries')}
								</p>
							{:else}
								<div class="overflow-x-auto">
									<table class="table table-sm">
										<thead>
											<tr>
												<th>{t('app.vnstat2.col_period')}</th>
												<th>{t('app.vnstat2.col_rx')}</th>
												<th>{t('app.vnstat2.col_tx')}</th>
												<th>{t('app.vnstat2.col_total')}</th>
											</tr>
										</thead>
										<tbody>
											{#each periodRows as row, idx (row.id ?? idx)}
												<tr>
													<td class="font-mono text-xs"
														>{formatPeriod(row)}</td
													>
													<td class="font-mono text-xs"
														>{formatBytes(row.rx)}</td
													>
													<td class="font-mono text-xs"
														>{formatBytes(row.tx)}</td
													>
													<td class="font-mono text-xs"
														>{formatBytes(row.rx + row.tx)}</td
													>
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							{/if}
						</div>
					{/if}
				</Section>
			{:else if tab === 'graphs'}
				<Section title={t('app.vnstat2.tab_graphs')}>
					<div class="space-y-4">
						<div class="flex flex-wrap items-end gap-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="vn-giface">
									{t('app.vnstat2.interface')}
								</label>
								<select
									id="vn-giface"
									class="select select-bordered select-sm"
									bind:value={selectedIface}
								>
									{#each status?.db_interfaces ?? [] as iface (iface)}
										<option value={iface}>{iface}</option>
									{/each}
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="vn-gmode">
									{t('app.vnstat2.period')}
								</label>
								<select
									id="vn-gmode"
									class="select select-bordered select-sm"
									bind:value={graphMode}
								>
									<option value="s">{t('app.vnstat2.mode_s')}</option>
									<option value="t">{t('app.vnstat2.mode_t')}</option>
									<option value="5">{t('app.vnstat2.mode_5')}</option>
									<option value="h">{t('app.vnstat2.mode_h')}</option>
									<option value="d">{t('app.vnstat2.mode_d')}</option>
									<option value="m">{t('app.vnstat2.mode_m')}</option>
									<option value="y">{t('app.vnstat2.mode_y')}</option>
								</select>
							</div>
							<button
								type="button"
								class="btn btn-sm btn-primary"
								data-testid="vnstat2-render-graph"
								disabled={graphLoading ||
									!status?.has_vnstati ||
									!(selectedIface || status?.db_interfaces[0])}
								onclick={() => void loadGraph()}
							>
								{t('app.vnstat2.load_graph')}
							</button>
						</div>

						{#if graphPng}
							<img
								src={graphPng}
								alt={`${selectedIface} vnStat`}
								class="max-w-full rounded-box border border-base-300"
								data-testid="vnstat2-graph-img"
							/>
						{:else if !graphLoading}
							<p class="text-sm text-base-content/70">
								{t('app.vnstat2.graph_unavailable')}
							</p>
						{/if}
					</div>
				</Section>
			{:else if tab === 'settings'}
				<div class="space-y-6">
					<Section title={t('app.vnstat2.monitored')}>
						<div class="mb-4 flex flex-wrap items-end gap-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="vn-new-if">
									{t('app.vnstat2.interface')}
								</label>
								<input
									id="vn-new-if"
									type="text"
									class="input input-bordered input-sm w-48"
									data-testid="vnstat2-new-iface"
									disabled={!canWriteUci}
									placeholder={t('app.vnstat2.iface_placeholder')}
									bind:value={newIface}
								/>
							</div>
							<button
								type="button"
								class="btn btn-sm btn-outline gap-1"
								data-testid="vnstat2-add-iface"
								disabled={!canWriteUci || !validIface(newIface)}
								onclick={addConfiguredIface}
							>
								<Plus class="h-3.5 w-3.5" />
								{t('app.vnstat2.add_iface')}
							</button>
						</div>

						<div class="flex flex-wrap gap-2">
							{#each configuredIfaces as iface (iface)}
								<span class="badge badge-outline gap-2 py-3 px-3 font-mono text-xs">
									{iface}
									<button
										type="button"
										class="text-error"
										aria-label={t('app.vnstat2.remove')}
										disabled={!canWriteUci}
										onclick={() => removeConfiguredIface(iface)}
									>
										<Trash2 class="h-3 w-3" />
									</button>
								</span>
							{/each}
						</div>
					</Section>

					<Section title={t('app.vnstat2.db_ifaces')}>
						{#if (status?.db_interfaces.length ?? 0) === 0}
							<p class="text-sm text-base-content/70">
								{t('app.vnstat2.no_db_ifaces')}
							</p>
						{:else}
							<div class="overflow-x-auto">
								<table class="table table-sm">
									<thead>
										<tr>
											<th>{t('app.vnstat2.interface')}</th>
											<th class="text-right"
												>{t('app.vnstat2.tab_settings')}</th
											>
										</tr>
									</thead>
									<tbody>
										{#each status?.db_interfaces ?? [] as iface (iface)}
											<tr>
												<td class="font-mono">{iface}</td>
												<td class="text-right space-x-2">
													<button
														type="button"
														class="btn btn-xs btn-outline"
														disabled={!canControl || busy}
														onclick={() => void handleDbReset(iface)}
													>
														{t('app.vnstat2.reset_db')}
													</button>
													<button
														type="button"
														class="btn btn-xs btn-ghost text-error"
														disabled={!canControl || busy}
														onclick={() => void handleDbRemove(iface)}
													>
														{t('app.vnstat2.delete_db')}
													</button>
												</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
					</Section>
				</div>
			{/if}
		{/snippet}
	</Tabs>
</div>
