<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, RefreshCw, RotateCw, Square } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import { getStatus, runService, type UsteerAction, type UsteerStatus } from './api';
	import {
		buildApRows,
		buildHearingRows,
		EVENT_LOG_TYPES,
		flagOpt,
		listArr,
		splitTokens,
		strOpt,
	} from './usteer';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('usteer'));
	const canControl = $derived(host.hasAccess('nuci-app-usteer', 'write'));

	let activeTab = $state('status');
	let status = $state<UsteerStatus | null>(null);
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const cfgSec = $derived(uci.sections('usteer', 'usteer')[0] ?? null);
	const secId = $derived(cfgSec?.['.name'] ?? '');

	const tabs = $derived([
		{ id: 'status', label: t('app.usteer.tab_status') },
		{ id: 'hearing', label: t('app.usteer.tab_hearing') },
		{ id: 'settings', label: t('app.usteer.tab_settings') },
	]);

	const apRows = $derived(
		status ? buildApRows(status.local_info, status.remote_info, t('app.usteer.this_ap')) : [],
	);
	const hearingRows = $derived(
		status
			? buildHearingRows(
					status.clients,
					status.local_info,
					status.remote_info,
					t('app.usteer.this_ap'),
				)
			: [],
	);
	const remoteHostEntries = $derived(status ? Object.entries(status.remote_hosts) : []);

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
			const [st] = await Promise.all([getStatus(host), uci.load('usteer')]);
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

	async function triggerService(action: UsteerAction): Promise<void> {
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
			error = t('app.usteer.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(key: string, value: string): void {
		if (!canWriteUci || !secId) return;
		const trimmed = value.trim();
		uci.set('usteer', secId, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(key: string, value: boolean): void {
		if (!canWriteUci || !secId) return;
		uci.set('usteer', secId, key, value ? '1' : '0');
	}

	function setList(key: string, text: string): void {
		if (!canWriteUci || !secId) return;
		const items = splitTokens(text);
		uci.set('usteer', secId, key, items.length === 0 ? undefined : items);
	}

	function toggleEventType(ev: string): void {
		if (!canWriteUci || !secId || !cfgSec) return;
		const current = listArr(cfgSec, 'event_log_types');
		const next = current.includes(ev) ? current.filter((x) => x !== ev) : [...current, ev];
		uci.set('usteer', secId, 'event_log_types', next.length === 0 ? undefined : next);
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
			<h1 class="text-2xl font-semibold">{t('app.usteer.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.usteer.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="usteer-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.usteer.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">{t('app.usteer.not_installed')}</div>
	{/if}

	{#if status}
		<Section title={t('app.usteer.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="usteer-state"
					>
						{status.running ? t('app.usteer.running') : t('app.usteer.stopped')}
					</span>
					<span
						class="badge {status.ubus_available ? 'badge-info' : 'badge-ghost'}"
						data-testid="usteer-ubus"
					>
						{status.ubus_available
							? t('app.usteer.ubus_online')
							: t('app.usteer.ubus_offline')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.usteer.boot_enabled')
							: t('app.usteer.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.usteer.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.usteer.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="usteer-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.usteer.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="usteer-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.usteer.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="usteer-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.usteer.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="usteer-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.usteer.disable_boot')
							: t('app.usteer.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Tabs {tabs} bind:active={activeTab}>
		{#snippet children(tab)}
			{#if tab === 'status'}
				<div class="space-y-6">
					<Section title={t('app.usteer.remote_hosts')}>
						{#if remoteHostEntries.length === 0}
							<p class="text-sm text-base-content/70">
								{t('app.usteer.no_remote_hosts')}
							</p>
						{:else}
							<div class="overflow-x-auto">
								<table class="table table-sm">
									<thead>
										<tr>
											<th>{t('app.usteer.col_ip')}</th>
											<th>{t('app.usteer.col_id')}</th>
										</tr>
									</thead>
									<tbody>
										{#each remoteHostEntries as [ip, meta] (ip)}
											<tr>
												<td class="font-mono">{ip}</td>
												<td class="font-mono">{meta?.id ?? '-'}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
					</Section>

					<Section title={t('app.usteer.ap_overview')}>
						{#if apRows.length === 0}
							<p class="text-sm text-base-content/70">{t('app.usteer.no_aps')}</p>
						{:else}
							<div class="overflow-x-auto">
								<table class="table table-sm">
									<thead>
										<tr>
											<th>{t('app.usteer.col_ap')}</th>
											<th>{t('app.usteer.col_iface')}</th>
											<th>{t('app.usteer.col_bssid')}</th>
											<th>{t('app.usteer.col_ssid')}</th>
											<th>{t('app.usteer.col_freq')}</th>
											<th>{t('app.usteer.col_assoc')}</th>
											<th>{t('app.usteer.col_noise')}</th>
											<th>{t('app.usteer.col_load')}</th>
											<th>{t('app.usteer.col_roam')}</th>
										</tr>
									</thead>
									<tbody>
										{#each apRows as row (row.key)}
											<tr>
												<td>{row.ap}</td>
												<td class="font-mono text-xs">{row.iface}</td>
												<td class="font-mono text-xs">{row.bssid}</td>
												<td>{row.ssid}</td>
												<td>{row.freq ?? '-'}</td>
												<td>{row.n_assoc ?? '-'}</td>
												<td>{row.noise ?? '-'}</td>
												<td>{row.load ?? '-'}</td>
												<td>{row.roam_src ?? 0} / {row.roam_tgt ?? 0}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
					</Section>
				</div>
			{:else if tab === 'hearing'}
				<Section title={t('app.usteer.hearing_title')}>
					{#if hearingRows.length === 0}
						<p class="text-sm text-base-content/70">{t('app.usteer.no_clients')}</p>
					{:else}
						<div class="overflow-x-auto">
							<table class="table table-sm">
								<thead>
									<tr>
										<th>{t('app.usteer.col_mac')}</th>
										<th>{t('app.usteer.col_ap')}</th>
										<th>{t('app.usteer.col_iface')}</th>
										<th>{t('app.usteer.col_ssid')}</th>
										<th>{t('app.usteer.col_freq')}</th>
										<th>{t('app.usteer.col_connected')}</th>
										<th>{t('app.usteer.col_signal')}</th>
									</tr>
								</thead>
								<tbody>
									{#each hearingRows as row (`${row.mac}-${row.ap}-${row.iface}`)}
										<tr>
											<td class="font-mono text-xs">{row.mac}</td>
											<td>{row.ap}</td>
											<td class="font-mono text-xs">{row.iface}</td>
											<td>{row.ssid}</td>
											<td>{row.freq ?? '-'}</td>
											<td
												>{row.connected
													? t('app.usteer.yes')
													: t('app.usteer.no')}</td
											>
											<td>{row.signal ?? '-'}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				</Section>
			{:else if tab === 'settings' && cfgSec}
				{@const eventTypes = listArr(cfgSec, 'event_log_types')}
				<div class="space-y-6">
					<Section title={t('app.usteer.sec_general')}>
						<div class="flex flex-wrap gap-6 mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'syslog', true)}
									onchange={(e) => setFlag('syslog', e.currentTarget.checked)}
								/>
								<span>{t('app.usteer.syslog')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="usteer-local-mode"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'local_mode', false)}
									onchange={(e) => setFlag('local_mode', e.currentTarget.checked)}
								/>
								<span>{t('app.usteer.local_mode')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'ipv6', false)}
									onchange={(e) => setFlag('ipv6', e.currentTarget.checked)}
								/>
								<span>{t('app.usteer.ipv6')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'assoc_steering', false)}
									onchange={(e) =>
										setFlag('assoc_steering', e.currentTarget.checked)}
								/>
								<span>{t('app.usteer.assoc_steering')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'probe_steering', false)}
									onchange={(e) =>
										setFlag('probe_steering', e.currentTarget.checked)}
								/>
								<span>{t('app.usteer.probe_steering')}</span>
							</label>
						</div>
						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-net">
									{t('app.usteer.network')}
								</label>
								<input
									id="us-net"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="usteer-network"
									disabled={!canWriteUci}
									placeholder="lan"
									value={strOpt(cfgSec, 'network', 'lan')}
									oninput={(e) => setOpt('network', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-dbg">
									{t('app.usteer.debug_level')}
								</label>
								<select
									id="us-dbg"
									class="select select-bordered select-sm w-full"
									data-testid="usteer-debug-level"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'debug_level', '2')}
									onchange={(e) => setOpt('debug_level', e.currentTarget.value)}
								>
									<option value="0">{t('app.usteer.dbg_0')}</option>
									<option value="1">{t('app.usteer.dbg_1')}</option>
									<option value="2">{t('app.usteer.dbg_2')}</option>
									<option value="3">{t('app.usteer.dbg_3')}</option>
									<option value="4">{t('app.usteer.dbg_4')}</option>
									<option value="5">{t('app.usteer.dbg_5')}</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-script">
									{t('app.usteer.node_up_script')}
								</label>
								<input
									id="us-script"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'node_up_script')}
									oninput={(e) => setOpt('node_up_script', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>

					<Section title={t('app.usteer.sec_roaming')}>
						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-mincon">
									{t('app.usteer.min_connect_snr')}
								</label>
								<input
									id="us-mincon"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'min_connect_snr')}
									oninput={(e) =>
										setOpt('min_connect_snr', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-minsnr">
									{t('app.usteer.min_snr')}
								</label>
								<input
									id="us-minsnr"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="usteer-min-snr"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'min_snr')}
									oninput={(e) => setOpt('min_snr', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-minkick">
									{t('app.usteer.min_snr_kick_delay')}
								</label>
								<input
									id="us-minkick"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="5000"
									value={strOpt(cfgSec, 'min_snr_kick_delay')}
									oninput={(e) =>
										setOpt('min_snr_kick_delay', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-roamscansnr">
									{t('app.usteer.roam_scan_snr')}
								</label>
								<input
									id="us-roamscansnr"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'roam_scan_snr')}
									oninput={(e) => setOpt('roam_scan_snr', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-roamtrigsnr">
									{t('app.usteer.roam_trigger_snr')}
								</label>
								<input
									id="us-roamtrigsnr"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'roam_trigger_snr')}
									oninput={(e) =>
										setOpt('roam_trigger_snr', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-sigdiff">
									{t('app.usteer.signal_diff_threshold')}
								</label>
								<input
									id="us-sigdiff"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'signal_diff_threshold')}
									oninput={(e) =>
										setOpt('signal_diff_threshold', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-roamkick">
									{t('app.usteer.roam_kick_delay')}
								</label>
								<input
									id="us-roamkick"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="10000"
									value={strOpt(cfgSec, 'roam_kick_delay')}
									oninput={(e) =>
										setOpt('roam_kick_delay', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for="us-roamscantries"
								>
									{t('app.usteer.roam_scan_tries')}
								</label>
								<input
									id="us-roamscantries"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="3"
									value={strOpt(cfgSec, 'roam_scan_tries')}
									oninput={(e) =>
										setOpt('roam_scan_tries', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-roamscanint">
									{t('app.usteer.roam_scan_interval')}
								</label>
								<input
									id="us-roamscanint"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="10000"
									value={strOpt(cfgSec, 'roam_scan_interval')}
									oninput={(e) =>
										setOpt('roam_scan_interval', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>

					<Section title={t('app.usteer.sec_steering')}>
						<div class="mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'load_kick_enabled', false)}
									onchange={(e) =>
										setFlag('load_kick_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.usteer.load_kick_enabled')}</span>
							</label>
						</div>
						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-bsint">
									{t('app.usteer.band_steering_interval')}
								</label>
								<input
									id="us-bsint"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="120000"
									value={strOpt(cfgSec, 'band_steering_interval')}
									oninput={(e) =>
										setOpt('band_steering_interval', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-bssnr">
									{t('app.usteer.band_steering_min_snr')}
								</label>
								<input
									id="us-bssnr"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="-60"
									value={strOpt(cfgSec, 'band_steering_min_snr')}
									oninput={(e) =>
										setOpt('band_steering_min_snr', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-bsthr">
									{t('app.usteer.band_steering_threshold')}
								</label>
								<input
									id="us-bsthr"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="5"
									value={strOpt(cfgSec, 'band_steering_threshold')}
									oninput={(e) =>
										setOpt('band_steering_threshold', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-lbthr">
									{t('app.usteer.load_balancing_threshold')}
								</label>
								<input
									id="us-lbthr"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'load_balancing_threshold')}
									oninput={(e) =>
										setOpt('load_balancing_threshold', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-lkthr">
									{t('app.usteer.load_kick_threshold')}
								</label>
								<input
									id="us-lkthr"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="75"
									value={strOpt(cfgSec, 'load_kick_threshold')}
									oninput={(e) =>
										setOpt('load_kick_threshold', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-lkdelay">
									{t('app.usteer.load_kick_delay')}
								</label>
								<input
									id="us-lkdelay"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="10000"
									value={strOpt(cfgSec, 'load_kick_delay')}
									oninput={(e) =>
										setOpt('load_kick_delay', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-lkmin">
									{t('app.usteer.load_kick_min_clients')}
								</label>
								<input
									id="us-lkmin"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="10"
									value={strOpt(cfgSec, 'load_kick_min_clients')}
									oninput={(e) =>
										setOpt('load_kick_min_clients', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-linkm">
									{t('app.usteer.link_measurement_interval')}
								</label>
								<input
									id="us-linkm"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="30000"
									value={strOpt(cfgSec, 'link_measurement_interval')}
									oninput={(e) =>
										setOpt('link_measurement_interval', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-remint">
									{t('app.usteer.remote_update_interval')}
								</label>
								<input
									id="us-remint"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="1000"
									value={strOpt(cfgSec, 'remote_update_interval')}
									oninput={(e) =>
										setOpt('remote_update_interval', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>

					<Section title={t('app.usteer.sec_events')}>
						<div class="space-y-4">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-ssids">
									{t('app.usteer.ssid_list')}
								</label>
								<input
									id="us-ssids"
									type="text"
									class="input input-bordered input-sm w-full max-w-lg"
									disabled={!canWriteUci}
									value={listArr(cfgSec, 'ssid_list').join(' ')}
									oninput={(e) => setList('ssid_list', e.currentTarget.value)}
								/>
							</div>
							<div>
								<p class="mb-2 text-sm font-medium">
									{t('app.usteer.event_log_types')}
								</p>
								<div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
									{#each EVENT_LOG_TYPES as ev (ev)}
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm font-mono"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												disabled={!canWriteUci}
												checked={eventTypes.includes(ev)}
												onchange={() => toggleEventType(ev)}
											/>
											<span>{ev}</span>
										</label>
									{/each}
								</div>
							</div>
						</div>
					</Section>
				</div>
			{/if}
		{/snippet}
	</Tabs>
</div>
