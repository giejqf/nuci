<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, Plus, RefreshCw, Square, Trash2, Zap } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, toasts } from '@nuci/ui';
	import { getStatus, runAction, type WifiScheduleOp, type WifiScheduleStatus } from './api';
	import {
		DAYS_OF_WEEK,
		flagOpt,
		readDays,
		strOpt,
		validSectionName,
		validTime,
	} from './wifischedule';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('wifi_schedule'));
	const canControl = $derived(host.hasAccess('nuci-app-wifischedule', 'write'));

	let status = $state<WifiScheduleStatus | null>(null);
	let newEntryName = $state('');
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const globalSec = $derived(uci.sections('wifi_schedule', 'global')[0] ?? null);
	const globalId = $derived(globalSec?.['.name'] ?? '');
	const entries = $derived(uci.sections('wifi_schedule', 'entry'));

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
			const [st] = await Promise.all([getStatus(host), uci.load('wifi_schedule')]);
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

	async function trigger(op: WifiScheduleOp): Promise<void> {
		if (!canControl) return;
		busy = true;
		error = null;
		try {
			await runAction(host, op);
			stopPoll();
			pollTimer = setInterval(() => {
				void refreshStatus();
			}, 1000);
			await refreshStatus();
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			error = t('app.wifischedule.error_action', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(section: string, key: string, value: string): void {
		if (!canWriteUci || !section) return;
		const trimmed = value.trim();
		uci.set('wifi_schedule', section, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(section: string, key: string, value: boolean): void {
		if (!canWriteUci || !section) return;
		uci.set('wifi_schedule', section, key, value ? '1' : '0');
	}

	function toggleDay(section: string, currentDays: string[], day: string): void {
		if (!canWriteUci) return;
		const next = currentDays.includes(day)
			? currentDays.filter((d) => d !== day)
			: [...currentDays, day];
		uci.set(
			'wifi_schedule',
			section,
			'daysofweek',
			next.length === 0 ? undefined : next.join(' '),
		);
	}

	function addEntry(): void {
		if (!canWriteUci) return;
		const name = newEntryName.trim();
		if (!validSectionName(name) || entries.some((e) => e['.name'] === name)) return;
		uci.add('wifi_schedule', 'entry', name);
		uci.set('wifi_schedule', name, 'enabled', '0');
		uci.set('wifi_schedule', name, 'daysofweek', 'Monday Tuesday Wednesday Thursday Friday');
		uci.set('wifi_schedule', name, 'starttime', '08:00');
		uci.set('wifi_schedule', name, 'stoptime', '22:00');
		uci.set('wifi_schedule', name, 'forcewifidown', '0');
		newEntryName = '';
	}

	function removeEntry(section: string): void {
		if (!canWriteUci) return;
		uci.remove('wifi_schedule', section);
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
			<h1 class="text-2xl font-semibold">{t('app.wifischedule.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.wifischedule.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="wifischedule-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.wifischedule.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			{t('app.wifischedule.not_installed')}
		</div>
	{/if}

	{#if status}
		<Section title={t('app.wifischedule.controls')}>
			<div class="space-y-4">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex flex-wrap items-center gap-2">
						<span class="badge badge-outline">
							{status.enabled
								? t('app.wifischedule.boot_enabled')
								: t('app.wifischedule.boot_disabled')}
						</span>
						{#if status.job.running}
							<span class="text-xs text-base-content/70"
								>{t('app.wifischedule.job_running')}</span
							>
						{/if}
					</div>
					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="wifischedule-sync-cron"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void trigger('cron')}
						>
							<Zap class="h-3.5 w-3.5" />
							{t('app.wifischedule.sync_cron')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void trigger('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.wifischedule.wifi_on')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void trigger('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.wifischedule.wifi_off')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void trigger('forcestop')}
						>
							{t('app.wifischedule.wifi_force_off')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void trigger(status?.enabled ? 'disable' : 'enable')}
						>
							{status.enabled
								? t('app.wifischedule.disable_boot')
								: t('app.wifischedule.enable_boot')}
						</button>
					</div>
				</div>

				<div>
					<h3 class="text-sm font-medium mb-1">{t('app.wifischedule.cron_active')}</h3>
					{#if status.cron_entries.length === 0}
						<p
							class="text-xs text-base-content/70"
							data-testid="wifischedule-cron-empty"
						>
							{t('app.wifischedule.no_cron')}
						</p>
					{:else}
						<pre
							class="rounded-box bg-base-200 p-3 font-mono text-xs overflow-auto"
							data-testid="wifischedule-cron-list">{status.cron_entries.join(
								'\n',
							)}</pre>
					{/if}
				</div>
			</div>
		</Section>
	{/if}

	{#if globalSec}
		{@const unloadMods = flagOpt(globalSec, 'unload_modules', false)}
		<Section title={t('app.wifischedule.global')}>
			<div class="flex flex-wrap gap-6 mb-4">
				<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
					<input
						type="checkbox"
						class="checkbox checkbox-sm"
						data-testid="wifischedule-enabled"
						disabled={!canWriteUci}
						checked={flagOpt(globalSec, 'enabled', false)}
						onchange={(e) => setFlag(globalId, 'enabled', e.currentTarget.checked)}
					/>
					<span>{t('app.wifischedule.enabled')}</span>
				</label>
				<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
					<input
						type="checkbox"
						class="checkbox checkbox-sm"
						disabled={!canWriteUci}
						checked={flagOpt(globalSec, 'logging', false)}
						onchange={(e) => setFlag(globalId, 'logging', e.currentTarget.checked)}
					/>
					<span>{t('app.wifischedule.logging')}</span>
				</label>
				<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
					<input
						type="checkbox"
						class="checkbox checkbox-sm"
						disabled={!canWriteUci}
						checked={unloadMods}
						onchange={(e) =>
							setFlag(globalId, 'unload_modules', e.currentTarget.checked)}
					/>
					<span>{t('app.wifischedule.unload_modules')}</span>
				</label>
			</div>

			<div class="grid gap-4 md:grid-cols-3">
				<div>
					<label class="mb-1 block text-sm font-medium" for="ws-recheck">
						{t('app.wifischedule.recheck_interval')}
					</label>
					<input
						id="ws-recheck"
						type="text"
						class="input input-bordered input-sm w-full"
						disabled={!canWriteUci}
						placeholder="10"
						value={strOpt(globalSec, 'recheck_interval', '10')}
						oninput={(e) => setOpt(globalId, 'recheck_interval', e.currentTarget.value)}
					/>
				</div>
				<div>
					<label class="mb-1 block text-sm font-medium" for="ws-retries">
						{t('app.wifischedule.modules_retries')}
					</label>
					<input
						id="ws-retries"
						type="text"
						class="input input-bordered input-sm w-full"
						disabled={!canWriteUci}
						placeholder="10"
						value={strOpt(globalSec, 'modules_retries', '10')}
						oninput={(e) => setOpt(globalId, 'modules_retries', e.currentTarget.value)}
					/>
				</div>
				<div>
					<label class="mb-1 block text-sm font-medium" for="ws-ignore">
						{t('app.wifischedule.ignore_stations')}
					</label>
					<input
						id="ws-ignore"
						type="text"
						class="input input-bordered input-sm w-full"
						disabled={!canWriteUci}
						value={strOpt(globalSec, 'ignore_stations')}
						oninput={(e) => setOpt(globalId, 'ignore_stations', e.currentTarget.value)}
					/>
				</div>
				{#if unloadMods}
					<div class="md:col-span-3">
						<label class="mb-1 block text-sm font-medium" for="ws-mods">
							{t('app.wifischedule.modules')}
						</label>
						<input
							id="ws-mods"
							type="text"
							class="input input-bordered input-sm w-full"
							disabled={!canWriteUci}
							value={strOpt(globalSec, 'modules')}
							oninput={(e) => setOpt(globalId, 'modules', e.currentTarget.value)}
						/>
						{#if status?.detected_modules}
							<p class="mt-1 text-xs text-base-content/70 font-mono">
								{t('app.wifischedule.detected_modules', {
									modules: status.detected_modules,
								})}
							</p>
						{/if}
					</div>
				{/if}
			</div>
		</Section>
	{/if}

	<Section title={t('app.wifischedule.entries')}>
		<div class="mb-4 flex flex-wrap items-end gap-2">
			<div>
				<label class="mb-1 block text-sm font-medium" for="ws-new-entry">
					{t('app.wifischedule.new_entry_name')}
				</label>
				<input
					id="ws-new-entry"
					type="text"
					class="input input-bordered input-sm w-56"
					data-testid="wifischedule-new-entry"
					disabled={!canWriteUci}
					placeholder="NightOff"
					bind:value={newEntryName}
				/>
			</div>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				data-testid="wifischedule-add-entry"
				disabled={!canWriteUci || !validSectionName(newEntryName)}
				onclick={addEntry}
			>
				<Plus class="h-3.5 w-3.5" />
				{t('app.wifischedule.add_entry')}
			</button>
		</div>

		{#if entries.length === 0}
			<p class="text-sm text-base-content/70">{t('app.wifischedule.no_entries')}</p>
		{:else}
			<div class="space-y-4">
				{#each entries as entry, idx (entry['.name'])}
					{@const secId = entry['.name']}
					{@const days = readDays(entry)}
					{@const startVal = strOpt(entry, 'starttime', '06:00')}
					{@const stopVal = strOpt(entry, 'stoptime', '22:00')}
					<div class="rounded-box border border-base-300 bg-base-100 p-4 space-y-3">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h3 class="font-semibold font-mono text-sm">{secId}</h3>
							<button
								type="button"
								class="btn btn-xs btn-ghost text-error gap-1"
								disabled={!canWriteUci}
								onclick={() => removeEntry(secId)}
							>
								<Trash2 class="h-3.5 w-3.5" />
								{t('app.wifischedule.remove')}
							</button>
						</div>

						<div class="flex flex-wrap gap-6">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid={`wifischedule-entry-enabled-${idx}`}
									disabled={!canWriteUci}
									checked={flagOpt(entry, 'enabled', false)}
									onchange={(e) =>
										setFlag(secId, 'enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.wifischedule.entry_enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(entry, 'forcewifidown', false)}
									onchange={(e) =>
										setFlag(secId, 'forcewifidown', e.currentTarget.checked)}
								/>
								<span>{t('app.wifischedule.forcewifidown')}</span>
							</label>
						</div>

						<div class="grid gap-3 md:grid-cols-2">
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`ws-start-${secId}`}
								>
									{t('app.wifischedule.starttime')}
								</label>
								<input
									id={`ws-start-${secId}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="06:00"
									value={startVal}
									oninput={(e) =>
										setOpt(secId, 'starttime', e.currentTarget.value)}
								/>
								{#if !validTime(startVal)}
									<p class="mt-1 text-xs text-error">
										{t('app.wifischedule.invalid_time')}
									</p>
								{/if}
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`ws-stop-${secId}`}
								>
									{t('app.wifischedule.stoptime')}
								</label>
								<input
									id={`ws-stop-${secId}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="22:00"
									value={stopVal}
									oninput={(e) =>
										setOpt(secId, 'stoptime', e.currentTarget.value)}
								/>
								{#if !validTime(stopVal)}
									<p class="mt-1 text-xs text-error">
										{t('app.wifischedule.invalid_time')}
									</p>
								{/if}
							</div>
						</div>

						<div>
							<p class="mb-2 text-sm font-medium">{t('app.wifischedule.days')}</p>
							<div class="flex flex-wrap gap-3">
								{#each DAYS_OF_WEEK as day (day)}
									<label
										class="inline-flex cursor-pointer items-center gap-1.5 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-xs"
											disabled={!canWriteUci}
											checked={days.includes(day)}
											onchange={() => toggleDay(secId, days, day)}
										/>
										<span>{t(`app.wifischedule.day_${day}`)}</span>
									</label>
								{/each}
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Section>
</div>
